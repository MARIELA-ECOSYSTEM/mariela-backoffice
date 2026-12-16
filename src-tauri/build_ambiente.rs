//! Fase 22.8.8.7 (M7) — travas de BUILD do ambiente (incluído pelo caminho em `build.rs` e nos testes da lib).
//!
//! Recalcula a configuração EFETIVA do Tauri exatamente como o `tauri-build` 2.7.4 e o `tauri-codegen` 2.7.4 fazem
//! (`tauri.conf.json` + JSON Merge Patch (RFC 7386) do conteúdo da variável `TAURI_CONFIG`, que o CLI preenche com o
//! `--config`) e recusa o build quando feature, perfil e identidade não correspondem. Não lê nenhum `.env`.

use serde_json::Value;

/// Arquivos que o Tauri leria ou mesclaria AUTOMATICAMENTE (sem `--config`): a configuração isolada nunca pode ter
/// um desses nomes, e a existência de qualquer um deles impede o build (a identidade deixaria de ser explícita).
pub const ARQUIVOS_AUTOMATICOS_PROIBIDOS: [&str; 11] = [
    "tauri.conf.json5",
    "Tauri.toml",
    "tauri.windows.conf.json",
    "tauri.windows.conf.json5",
    "Tauri.windows.toml",
    "tauri.macos.conf.json",
    "tauri.macos.conf.json5",
    "Tauri.macos.toml",
    "tauri.linux.conf.json",
    "tauri.linux.conf.json5",
    "Tauri.linux.toml",
];

/// JSON Merge Patch (RFC 7386) — mesma semântica do crate `json-patch` usado pelo Tauri: objetos são mesclados
/// recursivamente, `null` remove a chave, qualquer outro valor (inclusive arrays) substitui.
pub fn mesclar(alvo: &mut Value, patch: &Value) {
    if let Value::Object(campos) = patch {
        if !alvo.is_object() {
            *alvo = Value::Object(Default::default());
        }
        let objeto = alvo.as_object_mut().expect("objeto");
        for (chave, valor) in campos {
            if valor.is_null() {
                objeto.remove(chave);
            } else {
                mesclar(objeto.entry(chave.clone()).or_insert(Value::Null), valor);
            }
        }
    } else {
        *alvo = patch.clone();
    }
}

/// Configuração efetiva: base (`tauri.conf.json`) + `TAURI_CONFIG` (JSON inline, como no Tauri).
pub fn configuracao_efetiva(base: &str, tauri_config: Option<&str>) -> Result<Value, String> {
    let mut efetiva: Value =
        serde_json::from_str(base).map_err(|e| format!("tauri.conf.json inválido: {e}"))?;
    if let Some(inline) = tauri_config {
        let patch: Value = serde_json::from_str(inline)
            .map_err(|e| format!("TAURI_CONFIG não é um JSON válido: {e}"))?;
        mesclar(&mut efetiva, &patch);
    }
    Ok(efetiva)
}

fn definido(objeto: &Value, chaves: &[&str]) -> bool {
    chaves
        .iter()
        .any(|c| objeto.get(*c).is_some_and(|v| !v.is_null()))
}

/// Regras de build. `isolado` = feature `ambiente-isolado`; `depuracao` = `debug_assertions` do alvo.
pub fn verificar(isolado: bool, depuracao: bool, efetiva: &Value) -> Result<(), String> {
    use crate::identidades::{ISOLADO, OFICIAL};

    if isolado && !depuracao {
        return Err("a feature `ambiente-isolado` é exclusiva de desenvolvimento: não pode ser compilada em perfil \
             release (sem debug_assertions)"
            .into());
    }

    let identifier = efetiva
        .get("identifier")
        .and_then(Value::as_str)
        .unwrap_or("");
    match (isolado, identifier) {
        (true, id) if id == ISOLADO.identifier => {}
        (false, id) if id == OFICIAL.identifier => {}
        (true, _) => {
            return Err(format!(
                "feature `ambiente-isolado` ativa sem a configuração isolada (identifier efetivo `{identifier}`; \
                 esperado `{}`). Use: bun run tauri:isolado",
                ISOLADO.identifier
            ))
        }
        (false, _) => {
            return Err(format!(
                "configuração com identifier `{identifier}` sem a feature correspondente (o build oficial exige \
                 `{}`; a configuração isolada exige `--features ambiente-isolado`; a de homologação, \
                 `--features ambiente-homologacao`)",
                OFICIAL.identifier
            ))
        }
    }

    verificar_diretorio_de_dados(efetiva)?;

    if isolado {
        let bundle_ativo = efetiva
            .get("bundle")
            .and_then(|b| b.get("active"))
            .and_then(Value::as_bool);
        if bundle_ativo != Some(false) {
            return Err(
                "a configuração isolada precisa desabilitar o empacotamento (`bundle.active: false`)".into(),
            );
        }
    }
    Ok(())
}

/// O diretório de dados do WebView2 precisa derivar SOMENTE do identifier (todos os ambientes).
fn verificar_diretorio_de_dados(efetiva: &Value) -> Result<(), String> {
    let app = efetiva.get("app").cloned().unwrap_or(Value::Null);
    if definido(
        &app,
        &["appDirectoriesOverride", "app-directories-override"],
    ) {
        return Err("a configuração redefine `app.appDirectoriesOverride`: proibido".into());
    }
    let janelas = app
        .get("windows")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    if janelas
        .iter()
        .any(|j| definido(j, &["dataDirectory", "data-directory"]))
    {
        return Err("uma janela redefine `dataDirectory`: proibido".into());
    }
    Ok(())
}

/// Fase 7.6.1 — prefixo obrigatório do título das janelas do app de homologação.
pub const PREFIXO_TITULO_HOMOLOGACAO: &str = "[HOMOLOGAÇÃO]";

/// Fase 7.6.1 — fontes aceitas no `connect-src` do app de HOMOLOGAÇÃO: o próprio app, o IPC do Tauri e o Backend
/// LOCAL (`http://127.0.0.1:<porta>`, exatamente). Fase 7.6.2: o R2 só pela origem EXATA do bucket
/// (`https://<bucket>.<conta>.r2.cloudflarestorage.com`, ver [`origem_exata_do_r2`]) — nunca por curinga.
/// Qualquer outra — em especial a API de produção — reprova o build.
pub fn fonte_permitida_na_homologacao(fonte: &str) -> bool {
    match fonte {
        "'self'" | "ipc:" | "http://ipc.localhost" => true,
        _ => porta_do_backend_local(fonte).is_some() || origem_exata_do_r2(fonte),
    }
}

/// Fase 7.6.2 — origem EXATA do endpoint S3 do bucket no R2, no formato da URL pré-assinada (virtual-host):
/// `https://<bucket>.<id da conta>.r2.cloudflarestorage.com`, sem curinga, caminho, porta nem barra final.
/// `bucket`: 3–63 caracteres, minúsculas, dígitos e hífen (sem começar/terminar com hífen); conta: 32 hexadecimais.
pub fn origem_exata_do_r2(fonte: &str) -> bool {
    let Some(host) = fonte
        .strip_prefix("https://")
        .and_then(|h| h.strip_suffix(".r2.cloudflarestorage.com"))
    else {
        return false;
    };
    let Some((bucket, conta)) = host.split_once('.') else {
        return false;
    };
    let bucket_valido = (3..=63).contains(&bucket.len())
        && bucket
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !bucket.starts_with('-')
        && !bucket.ends_with('-');
    let conta_valida = conta.len() == 32
        && conta
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
    bucket_valido && conta_valida
}

/// `http://127.0.0.1:<porta>` (sem caminho, porta 1–65535, nunca a 27017 do MongoDB) → porta.
pub fn porta_do_backend_local(fonte: &str) -> Option<u16> {
    let porta = fonte.strip_prefix("http://127.0.0.1:")?;
    if porta.is_empty() || porta.len() > 5 || !porta.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    match porta.parse::<u16>() {
        Ok(p) if p != 0 && p != 27017 => Some(p),
        _ => None,
    }
}

/// Fontes do `connect-src` da configuração efetiva (string separada por espaços ou lista, como no Tauri).
fn fontes_connect_src(efetiva: &Value) -> Option<Vec<String>> {
    let diretiva = efetiva
        .get("app")?
        .get("security")?
        .get("csp")?
        .get("connect-src")?;
    let fontes: Vec<String> = match diretiva {
        Value::String(s) => s.split_whitespace().map(str::to_owned).collect(),
        Value::Array(lista) => lista
            .iter()
            .map(|v| v.as_str().map(str::to_owned))
            .collect::<Option<Vec<_>>>()?,
        _ => return None,
    };
    Some(fontes)
}

/// Fase 7.6.1 — regras de build com as TRÊS variantes. `homologacao` = feature `ambiente-homologacao`. Sem ela, as
/// regras são exatamente as de [`verificar`] (oficial e isolado não mudam).
pub fn verificar_variantes(
    isolado: bool,
    homologacao: bool,
    depuracao: bool,
    efetiva: &Value,
) -> Result<(), String> {
    use crate::identidades::HOMOLOGACAO;

    if isolado && homologacao {
        return Err(
            "as features `ambiente-isolado` e `ambiente-homologacao` são mutuamente exclusivas"
                .into(),
        );
    }
    if !homologacao {
        return verificar(isolado, depuracao, efetiva);
    }

    let identifier = efetiva
        .get("identifier")
        .and_then(Value::as_str)
        .unwrap_or("");
    if identifier != HOMOLOGACAO.identifier {
        return Err(format!(
            "feature `ambiente-homologacao` ativa sem a configuração de homologação (identifier efetivo \
             `{identifier}`; esperado `{}`). Use: bun run tauri:homologacao",
            HOMOLOGACAO.identifier
        ));
    }

    verificar_diretorio_de_dados(efetiva)?;

    // Nunca gera instalador: o executável de homologação não pode substituir o app instalado.
    let bundle_ativo = efetiva
        .get("bundle")
        .and_then(|b| b.get("active"))
        .and_then(Value::as_bool);
    if bundle_ativo != Some(false) {
        return Err(
            "a configuração de homologação precisa desabilitar o empacotamento (`bundle.active: false`)".into(),
        );
    }

    let janelas = efetiva
        .get("app")
        .and_then(|a| a.get("windows"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    if janelas.is_empty()
        || !janelas.iter().all(|j| {
            j.get("title")
                .and_then(Value::as_str)
                .is_some_and(|t| t.starts_with(PREFIXO_TITULO_HOMOLOGACAO))
        })
    {
        return Err(format!(
            "toda janela da homologação precisa de título iniciado por `{PREFIXO_TITULO_HOMOLOGACAO}`"
        ));
    }

    let fontes = fontes_connect_src(efetiva).ok_or_else(|| {
        "a configuração de homologação precisa de uma CSP com `connect-src` explícito".to_string()
    })?;
    if let Some(proibida) = fontes.iter().find(|f| !fonte_permitida_na_homologacao(f)) {
        return Err(format!(
            "`connect-src` da homologação com destino não permitido: `{proibida}` (aceitos: 'self', ipc:, \
             http://ipc.localhost, http://127.0.0.1:<porta> e a origem EXATA do bucket \
             https://<bucket>.<conta>.r2.cloudflarestorage.com)"
        ));
    }
    if fontes.iter().filter(|f| origem_exata_do_r2(f)).count() > 1 {
        return Err(
            "`connect-src` da homologação pode liberar no máximo UMA origem de bucket do R2".into(),
        );
    }
    let backends: Vec<u16> = fontes
        .iter()
        .filter_map(|f| porta_do_backend_local(f))
        .collect();
    if backends.len() != 1 {
        return Err(format!(
            "`connect-src` da homologação precisa liberar exatamente UM Backend local (encontrados: {})",
            backends.len()
        ));
    }
    Ok(())
}

/// Nomes de arquivos automáticos presentes (para o `build.rs` recusar).
pub fn arquivos_automaticos_presentes(existe: impl Fn(&str) -> bool) -> Vec<&'static str> {
    ARQUIVOS_AUTOMATICOS_PROIBIDOS
        .iter()
        .copied()
        .filter(|nome| existe(nome))
        .collect()
}
