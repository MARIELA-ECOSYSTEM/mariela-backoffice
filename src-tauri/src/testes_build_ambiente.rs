//! Fase 22.8.8.7 (M7) — testes das travas de build (`build_ambiente.rs`) com os arquivos REAIS de configuração.
//! Complementam os testes negativos de compilação (o `build.rs` executado de verdade pelo cargo/CLI).

use crate::build_ambiente::{
    arquivos_automaticos_presentes, configuracao_efetiva, mesclar, origem_exata_do_r2,
    porta_do_backend_local, verificar, verificar_csp, verificar_variantes,
};
use crate::identidades::{HOMOLOGACAO, ISOLADO, OFICIAL};
use serde_json::{json, Value};

fn ler(nome: &str) -> String {
    std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(nome))
        .expect(nome)
}
fn oficial() -> Value {
    configuracao_efetiva(&ler("tauri.conf.json"), None).unwrap()
}
fn isolada() -> Value {
    configuracao_efetiva(
        &ler("tauri.conf.json"),
        Some(&ler("tauri.isolado.conf.json")),
    )
    .unwrap()
}

#[test]
fn producao_compila_em_release_e_debug_sem_a_feature() {
    assert_eq!(verificar(false, false, &oficial()), Ok(()));
    assert_eq!(verificar(false, true, &oficial()), Ok(())); // `cargo check/test`; o `tauri dev` é barrado em `run`
}

#[test]
fn isolado_compila_somente_com_feature_configuracao_e_debug() {
    assert_eq!(verificar(true, true, &isolada()), Ok(()));
}

#[test]
fn feature_sem_configuracao_isolada_falha() {
    let erro = verificar(true, true, &oficial()).unwrap_err();
    assert!(erro.contains("sem a configuração isolada"), "{erro}");
}

#[test]
fn configuracao_isolada_sem_feature_falha() {
    for depuracao in [true, false] {
        let erro = verificar(false, depuracao, &isolada()).unwrap_err();
        assert!(erro.contains("sem a feature"), "{erro}");
    }
}

#[test]
fn feature_em_perfil_release_falha_mesmo_com_a_configuracao_isolada() {
    let erro = verificar(true, false, &isolada()).unwrap_err();
    assert!(erro.contains("perfil release"), "{erro}");
}

#[test]
fn bundle_do_ambiente_isolado_precisa_estar_desabilitado() {
    let mut sem_bundle = isolada();
    sem_bundle["bundle"]["active"] = json!(true);
    assert!(verificar(true, true, &sem_bundle).is_err());
    sem_bundle["bundle"]
        .as_object_mut()
        .unwrap()
        .remove("active");
    assert!(verificar(true, true, &sem_bundle).is_err());
}

#[test]
fn redefinir_o_diretorio_de_dados_falha_nos_dois_ambientes() {
    for (isolado, base) in [(false, oficial()), (true, isolada())] {
        for patch in [
            json!({ "app": { "appDirectoriesOverride": "./app-data" } }),
            json!({ "app": { "app-directories-override": { "localData": "$TEMP/x" } } }),
            json!({ "app": { "windows": [{ "label": "main", "dataDirectory": "x" }] } }),
            json!({ "app": { "windows": [{ "label": "main", "data-directory": "x" }] } }),
        ] {
            let mut efetiva = base.clone();
            mesclar(&mut efetiva, &patch);
            assert!(verificar(isolado, true, &efetiva).is_err(), "{patch}");
        }
    }
}

#[test]
fn configuracao_isolada_efetiva_tem_exatamente_a_identidade_e_a_janela_esperadas() {
    let efetiva = isolada();
    assert_eq!(efetiva["identifier"], json!(ISOLADO.identifier));
    assert_eq!(efetiva["bundle"]["active"], json!(false));
    let janelas = efetiva["app"]["windows"].as_array().unwrap();
    assert_eq!(janelas.len(), 1);
    assert_eq!(janelas[0]["label"], json!("main"));
    assert!(janelas[0]["title"]
        .as_str()
        .unwrap()
        .starts_with("[ISOLADO – TESTE]"));
    // A política de segurança (CSP) é herdada da oficial, sem alteração.
    assert_eq!(efetiva["app"]["security"], oficial()["app"]["security"]);
}

#[test]
fn configuracao_isolada_so_toca_identidade_janela_e_empacotamento() {
    let patch: Value = serde_json::from_str(&ler("tauri.isolado.conf.json")).unwrap();
    let mut chaves: Vec<&str> = patch
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    chaves.sort_unstable();
    assert_eq!(chaves, ["app", "bundle", "identifier"]);
    let app: Vec<&str> = patch["app"]
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(app, ["windows"]); // nada de security, withGlobalTauri, diretórios…
    let texto = ler("tauri.isolado.conf.json");
    for proibido in [
        "http://",
        "https://",
        "remote",
        "permissions",
        "capabilities",
    ] {
        assert!(!texto.contains(proibido), "{proibido}");
    }
}

#[test]
fn configuracao_oficial_permanece_intacta() {
    let efetiva = oficial();
    assert_eq!(efetiva["identifier"], json!(OFICIAL.identifier));
    assert_eq!(efetiva["productName"], json!("MARIELA Backoffice"));
    assert_eq!(efetiva["bundle"]["active"], json!(true));
    assert_eq!(
        efetiva["app"]["windows"][0]["title"],
        json!("MARIELA Backoffice")
    );
    assert!(efetiva["app"].get("appDirectoriesOverride").is_none());
    assert!(efetiva["app"]["windows"][0].get("dataDirectory").is_none());
    assert_eq!(
        efetiva["build"]["beforeBuildCommand"],
        json!("bun run build:desktop")
    );
}

#[test]
fn nenhum_arquivo_de_configuracao_automatico_existe() {
    let raiz = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    assert!(arquivos_automaticos_presentes(|n| raiz.join(n).exists()).is_empty());
    // A configuração isolada não tem nome de arquivo mesclado automaticamente.
    assert_eq!(
        arquivos_automaticos_presentes(|n| n == "tauri.isolado.conf.json"),
        Vec::<&str>::new()
    );
    assert_eq!(
        arquivos_automaticos_presentes(|n| n == "tauri.windows.conf.json"),
        ["tauri.windows.conf.json"]
    );
}

#[test]
fn mescla_segue_a_rfc_7386() {
    let mut alvo = json!({ "a": 1, "b": { "c": 2, "d": 3 }, "l": [1, 2] });
    mesclar(
        &mut alvo,
        &json!({ "a": null, "b": { "c": 9 }, "l": [7], "n": "x" }),
    );
    assert_eq!(alvo, json!({ "b": { "c": 9, "d": 3 }, "l": [7], "n": "x" }));
}

// ─── Fase 7.6.1: variante de HOMOLOGAÇÃO desktop ─────────────────────────────────────────────────────────────────

fn homologacao() -> Value {
    configuracao_efetiva(
        &ler("tauri.conf.json"),
        Some(&ler("tauri.homologacao.conf.json")),
    )
    .unwrap()
}

#[test]
fn homologacao_compila_em_release_e_debug_com_feature_e_configuracao() {
    for depuracao in [false, true] {
        assert_eq!(
            verificar_variantes(false, true, depuracao, &homologacao()),
            Ok(())
        );
    }
}

#[test]
fn sem_a_feature_de_homologacao_as_regras_antigas_nao_mudam() {
    // Fase 8.5 (B-12) — as regras de IDENTIDADE não mudam; o build oficial de RELEASE passou a exigir também a origem
    // exata do R2 da configuração de produção (`csp_*` abaixo), por isso usa `oficial_de_release()`.
    assert_eq!(
        verificar_variantes(false, false, false, &oficial_de_release()),
        Ok(())
    );
    assert_eq!(verificar_variantes(false, false, true, &oficial()), Ok(()));
    assert_eq!(verificar_variantes(true, false, true, &isolada()), Ok(()));
    assert!(verificar_variantes(true, false, false, &isolada()).is_err());
}

#[test]
fn features_isolado_e_homologacao_juntas_falham() {
    for base in [oficial(), isolada(), homologacao()] {
        let erro = verificar_variantes(true, true, true, &base).unwrap_err();
        assert!(erro.contains("mutuamente exclusivas"), "{erro}");
    }
}

#[test]
fn feature_de_homologacao_sem_a_configuracao_falha() {
    for base in [oficial(), isolada()] {
        let erro = verificar_variantes(false, true, false, &base).unwrap_err();
        assert!(erro.contains("sem a configuração de homologação"), "{erro}");
    }
}

#[test]
fn configuracao_de_homologacao_sem_a_feature_falha_em_qualquer_perfil() {
    for depuracao in [true, false] {
        let erro = verificar_variantes(false, false, depuracao, &homologacao()).unwrap_err();
        assert!(erro.contains("sem a feature"), "{erro}");
        assert!(verificar_variantes(true, false, true, &homologacao()).is_err());
    }
}

#[test]
fn homologacao_nunca_gera_instalador() {
    let mut efetiva = homologacao();
    efetiva["bundle"]["active"] = json!(true);
    assert!(verificar_variantes(false, true, false, &efetiva).is_err());
    efetiva["bundle"].as_object_mut().unwrap().remove("active");
    assert!(verificar_variantes(false, true, false, &efetiva).is_err());
}

#[test]
fn homologacao_recusa_a_api_de_producao_e_qualquer_destino_externo_no_connect_src() {
    for extra in [
        "https://mariela-backend.onrender.com",
        "https://*.onrender.com",
        "https://api.github.com",
        "http://localhost:3076",
        "http://127.0.0.1",
        "http://127.0.0.1:3076/api/v1",
        "http://127.0.0.1:27017",
        "https://127.0.0.1:3076",
        "*",
        "https:",
        "http:",
        // Fase 7.6.2 — R2 só pela origem EXATA do bucket: curingas e formas malformadas são recusados.
        "https://*.r2.cloudflarestorage.com",
        "https://r2.cloudflarestorage.com",
        "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
        "https://*.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
        "https://mariela-midia.0123456789ABCDEF0123456789ABCDEF.r2.cloudflarestorage.com",
        "https://mariela-midia.0123456789abcdef.r2.cloudflarestorage.com",
        "https://Mariela.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
        "https://-midia.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
        "https://mariela-midia.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/",
        "https://mariela-midia.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com:443",
        "http://mariela-midia.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
        "https://a.b.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    ] {
        let mut efetiva = homologacao();
        let atual = efetiva["app"]["security"]["csp"]["connect-src"]
            .as_str()
            .unwrap()
            .to_owned();
        efetiva["app"]["security"]["csp"]["connect-src"] = json!(format!("{atual} {extra}"));
        let erro = verificar_variantes(false, true, false, &efetiva).unwrap_err();
        assert!(erro.contains("não permitido"), "{extra}: {erro}");
    }
}

#[test]
fn homologacao_aceita_no_maximo_uma_origem_exata_de_bucket_do_r2() {
    const R2: &str =
        "https://mariela-midia.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com";
    assert!(origem_exata_do_r2(R2));
    let mut com_r2 = homologacao();
    let atual = com_r2["app"]["security"]["csp"]["connect-src"]
        .as_str()
        .unwrap()
        .to_owned();
    com_r2["app"]["security"]["csp"]["connect-src"] = json!(format!("{atual} {R2}"));
    assert_eq!(verificar_variantes(false, true, false, &com_r2), Ok(()));

    let mut dois = homologacao();
    dois["app"]["security"]["csp"]["connect-src"] = json!(format!(
        "{atual} {R2} https://outro-bucket.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com"
    ));
    assert!(verificar_variantes(false, true, false, &dois)
        .unwrap_err()
        .contains("no máximo UMA origem"));
}

#[test]
fn homologacao_exige_exatamente_um_backend_local_e_csp_explicita() {
    let mut sem_backend = homologacao();
    sem_backend["app"]["security"]["csp"]["connect-src"] =
        json!("'self' ipc: http://ipc.localhost");
    assert!(verificar_variantes(false, true, false, &sem_backend)
        .unwrap_err()
        .contains("exatamente UM"));

    let mut dois = homologacao();
    dois["app"]["security"]["csp"]["connect-src"] =
        json!(["'self'", "http://127.0.0.1:3076", "http://127.0.0.1:3077"]);
    assert!(verificar_variantes(false, true, false, &dois)
        .unwrap_err()
        .contains("exatamente UM"));

    let mut lista = homologacao();
    lista["app"]["security"]["csp"]["connect-src"] =
        json!(["'self'", "ipc:", "http://127.0.0.1:4000"]);
    assert_eq!(verificar_variantes(false, true, false, &lista), Ok(()));

    let mut sem_csp = homologacao();
    sem_csp["app"]["security"]["csp"] = Value::Null;
    assert!(verificar_variantes(false, true, false, &sem_csp).is_err());
}

#[test]
fn homologacao_exige_titulo_identificavel_e_diretorio_de_dados_derivado_do_identifier() {
    let mut sem_titulo = homologacao();
    sem_titulo["app"]["windows"][0]["title"] = json!("MARIELA Backoffice");
    assert!(verificar_variantes(false, true, false, &sem_titulo).is_err());
    for patch in [
        json!({ "app": { "appDirectoriesOverride": "./app-data" } }),
        json!({ "app": { "windows": [{ "label": "main", "title": "[HOMOLOGAÇÃO] x", "dataDirectory": "x" }] } }),
    ] {
        let mut efetiva = homologacao();
        mesclar(&mut efetiva, &patch);
        assert!(
            verificar_variantes(false, true, false, &efetiva).is_err(),
            "{patch}"
        );
    }
}

#[test]
fn configuracao_de_homologacao_efetiva_tem_a_identidade_e_a_csp_esperadas() {
    let efetiva = homologacao();
    assert_eq!(efetiva["identifier"], json!(HOMOLOGACAO.identifier));
    assert_eq!(efetiva["bundle"]["active"], json!(false));
    let janelas = efetiva["app"]["windows"].as_array().unwrap();
    assert_eq!(janelas.len(), 1);
    assert_eq!(janelas[0]["label"], json!("main"));
    let csp = &efetiva["app"]["security"]["csp"];
    let connect = csp["connect-src"].as_str().unwrap();
    assert!(!connect.contains("onrender"));
    assert!(!connect.contains("github"));
    assert!(connect.contains("http://127.0.0.1:3076"));
    // Só o `connect-src` muda: as demais diretivas são as da produção.
    let mut csp_sem_connect = csp.clone();
    let mut oficial_sem_connect = oficial()["app"]["security"]["csp"].clone();
    csp_sem_connect
        .as_object_mut()
        .unwrap()
        .remove("connect-src");
    oficial_sem_connect
        .as_object_mut()
        .unwrap()
        .remove("connect-src");
    assert_eq!(csp_sem_connect, oficial_sem_connect);
    // Nenhum arquivo de homologação é mesclado automaticamente pelo Tauri.
    assert!(arquivos_automaticos_presentes(|n| n == "tauri.homologacao.conf.json").is_empty());
}

#[test]
fn configuracao_de_homologacao_so_toca_identidade_janela_csp_e_empacotamento() {
    let patch: Value = serde_json::from_str(&ler("tauri.homologacao.conf.json")).unwrap();
    let mut chaves: Vec<&str> = patch
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    chaves.sort_unstable();
    assert_eq!(chaves, ["app", "bundle", "identifier"]);
    let mut app: Vec<&str> = patch["app"]
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    app.sort_unstable();
    assert_eq!(app, ["security", "windows"]);
    let seguranca: Vec<&str> = patch["app"]["security"]
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(seguranca, ["csp"]);
    let csp: Vec<&str> = patch["app"]["security"]["csp"]
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(csp, ["connect-src"]);
}

#[test]
fn identidade_de_homologacao_e_distinta() {
    assert_ne!(HOMOLOGACAO.identifier, OFICIAL.identifier);
    assert_ne!(HOMOLOGACAO.identifier, ISOLADO.identifier);
    assert_eq!(porta_do_backend_local("http://127.0.0.1:3076"), Some(3076));
    for invalida in [
        "http://127.0.0.1:",
        "http://127.0.0.1:0",
        "http://127.0.0.1:65536",
        "http://127.0.0.1:27017",
        "http://127.0.0.1:30a",
        "http://127.0.0.1:3076/",
    ] {
        assert_eq!(porta_do_backend_local(invalida), None, "{invalida}");
    }
}

#[test]
fn tauri_config_invalido_falha() {
    assert!(configuracao_efetiva(&ler("tauri.conf.json"), Some("{nao json")).is_err());
}

// ─── Fase 8.5 (B-12): CSP sem curingas; R2 só pela origem exata, injetada no release ─────────────────────────────

/// Origem FICTÍCIA no formato exato do bucket (nunca a real).
const R2_FICTICIO: &str =
    "https://mariela-midia.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com";

/// Oficial + a configuração de produção do release (`scripts/release/csp-producao.mjs`), com a origem fictícia.
fn oficial_de_release() -> Value {
    let connect = oficial()["app"]["security"]["csp"]["connect-src"]
        .as_str()
        .unwrap()
        .to_string();
    let patch = json!({ "app": { "security": { "csp": {
        "connect-src": format!("{connect} {R2_FICTICIO}")
    } } } });
    configuracao_efetiva(&ler("tauri.conf.json"), Some(&patch.to_string())).unwrap()
}

fn com_diretiva(mut efetiva: Value, diretiva: &str, valor: &str) -> Value {
    efetiva["app"]["security"]["csp"][diretiva] = json!(valor);
    efetiva
}

#[test]
fn csp_versionada_nao_tem_curinga_esquema_generico_nem_r2() {
    let csp = oficial()["app"]["security"]["csp"].clone();
    let texto = csp.to_string();
    assert!(!texto.contains('*'), "{texto}");
    assert!(!texto.contains("r2.cloudflarestorage.com"), "{texto}");
    for diretiva in csp.as_object().unwrap().values() {
        for fonte in diretiva.as_str().unwrap().split_whitespace() {
            assert!(!["https:", "http:", "data:"].contains(&fonte), "{fonte}");
        }
    }
    assert_eq!(
        csp["img-src"],
        json!("'self' https://media.mariela.app blob:")
    );
    assert_eq!(
        csp["connect-src"],
        json!("'self' ipc: http://ipc.localhost https://mariela-backend.onrender.com https://api.github.com")
    );
}

#[test]
fn build_oficial_de_release_exige_a_origem_exata_do_r2_da_configuracao_de_producao() {
    // Debug (`cargo check/test`, CI): a CSP versionada basta.
    assert_eq!(verificar_variantes(false, false, true, &oficial()), Ok(()));
    // Release SEM a configuração de produção: recusado (o instalador ficaria sem o upload da galeria).
    let erro = verificar_variantes(false, false, false, &oficial()).unwrap_err();
    assert!(erro.contains("R2"), "{erro}");
    // Release COM a configuração de produção: aceito.
    assert_eq!(
        verificar_variantes(false, false, false, &oficial_de_release()),
        Ok(())
    );
}

#[test]
fn csp_recusa_curingas_esquemas_genericos_e_blob_fora_de_imagem_e_midia() {
    for (diretiva, valor) in [
        ("connect-src", "'self' https://*.r2.cloudflarestorage.com"),
        ("connect-src", "'self' *"),
        ("connect-src", "'self' https:"),
        ("connect-src", "'self' blob:"),
        ("connect-src", "'self' wss:"),
        ("img-src", "'self' https:"),
        ("img-src", "'self' data:"),
        ("img-src", "'self' https://*.mariela.app"),
        ("media-src", "'self' http:"),
        ("script-src", "'self' blob:"),
        ("default-src", "*"),
    ] {
        let efetiva = com_diretiva(oficial(), diretiva, valor);
        assert!(
            verificar_csp(false, &efetiva).is_err(),
            "{diretiva} = {valor} deveria ser recusado"
        );
    }
}

#[test]
fn csp_aceita_r2_so_pela_origem_exata_so_no_connect_src_e_no_maximo_uma() {
    assert_eq!(verificar_csp(true, &oficial_de_release()), Ok(()));
    // Origem exata fora do connect-src (ex.: img-src): recusada.
    let em_imagem = com_diretiva(oficial(), "img-src", &format!("'self' {R2_FICTICIO}"));
    assert!(verificar_csp(false, &em_imagem).is_err());
    // Duas origens de bucket: recusado.
    let connect = oficial_de_release()["app"]["security"]["csp"]["connect-src"]
        .as_str()
        .unwrap()
        .to_string();
    let duas = com_diretiva(
        oficial(),
        "connect-src",
        &format!("{connect} https://outro-bucket.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com"),
    );
    assert!(verificar_csp(false, &duas).is_err());
    // Formas malformadas do R2 (sem bucket, com porta, http): recusadas.
    for fonte in [
        "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
        "https://mariela-midia.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com:443",
        "http://mariela-midia.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    ] {
        let efetiva = com_diretiva(oficial(), "connect-src", &format!("'self' {fonte}"));
        assert!(verificar_csp(false, &efetiva).is_err(), "{fonte}");
    }
}

#[test]
fn csp_e_obrigatoria() {
    let mut sem = oficial();
    sem["app"]["security"]["csp"] = Value::Null;
    assert!(verificar_csp(false, &sem).is_err());
}

#[test]
fn isolado_e_homologacao_continuam_validos_com_a_nova_trava_de_csp() {
    assert_eq!(verificar_variantes(true, false, true, &isolada()), Ok(()));
    for depuracao in [true, false] {
        assert_eq!(
            verificar_variantes(false, true, depuracao, &homologacao()),
            Ok(())
        );
    }
    // Homologação com o R2 exato (`--r2-origem`, Fase 7.6.2): continua aceita.
    let mut com_r2 = homologacao();
    let connect = com_r2["app"]["security"]["csp"]["connect-src"]
        .as_str()
        .unwrap()
        .to_string();
    com_r2["app"]["security"]["csp"]["connect-src"] = json!(format!("{connect} {R2_FICTICIO}"));
    assert_eq!(verificar_variantes(false, true, false, &com_r2), Ok(()));
}
