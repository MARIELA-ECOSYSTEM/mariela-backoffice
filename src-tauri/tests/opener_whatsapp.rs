//! Fase 1 (v0.1.7) — permissão do plugin opener para o WhatsApp via `wa.me` (SOMENTE testes; nada daqui entra no
//! binário de produção). Nenhum teste abre navegador, WhatsApp ou qualquer URL.
//!
//! Três camadas de evidência:
//! 1. **Capability em disco** — só `desktop.json` concede o opener, só à janela `main`, só `opener:allow-open-url`, com
//!    exatamente dois endereços permitidos (releases do Backoffice e `https://wa.me/*`). Nenhuma outra capability
//!    concede o opener (nem `opener:default`).
//! 2. **ACL gerada pelo build** — o `tauri-build` (executado por este mesmo `cargo test`) gerou
//!    `gen/schemas/capabilities.json` com a permissão `wa.me`: é o que o binário embute.
//! 3. **Comparação de URL** — o plugin (`tauri-plugin-opener` 2.7.x, `scope.rs`) aceita a URL quando
//!    `glob::Pattern::new(<url da capability>).matches(<url recebida do frontend>)`, sem normalizar a string, e com o
//!    app padrão (o frontend chama `openUrl(url)` sem `with`). Aqui se aplica o MESMO comparador (`glob` travado no
//!    Cargo.lock) aos links que `src/utils/whatsapp-link.ts` produz e a endereços que precisam ser recusados.

use serde_json::Value;

const URL_RELEASES: &str = "https://github.com/MARIELA-ECOSYSTEM/mariela-backoffice/releases/*";
const URL_WHATSAPP: &str = "https://wa.me/*";

fn json_do_projeto(caminho: &str) -> Value {
    let completo = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(caminho);
    let texto = std::fs::read_to_string(&completo)
        .unwrap_or_else(|e| panic!("ler {}: {e}", completo.display()));
    serde_json::from_str(&texto).unwrap_or_else(|e| panic!("JSON de {}: {e}", completo.display()))
}

/// Entradas `allow` de `opener:allow-open-url` numa capability (vazio quando ela não concede o opener).
fn urls_permitidas(permissoes: &Value) -> Vec<String> {
    permissoes
        .as_array()
        .expect("permissions é uma lista")
        .iter()
        .filter(|p| p["identifier"] == "opener:allow-open-url")
        .flat_map(|p| p["allow"].as_array().cloned().unwrap_or_default())
        .map(|entrada| entrada["url"].as_str().expect("url").to_string())
        .collect()
}

fn identificadores(permissoes: &Value) -> Vec<String> {
    permissoes
        .as_array()
        .expect("permissions é uma lista")
        .iter()
        .map(|p| {
            p.as_str()
                .or_else(|| p["identifier"].as_str())
                .unwrap()
                .to_string()
        })
        .collect()
}

/// Mesma decisão do plugin para uma entrada `Url` com o app padrão: `url.matches(u)`.
fn permitida(url: &str) -> bool {
    [URL_RELEASES, URL_WHATSAPP].iter().any(|padrao| {
        glob::Pattern::new(padrao)
            .expect("padrão válido")
            .matches(url)
    })
}

#[test]
fn so_desktop_json_concede_o_opener_so_a_janela_main_e_so_os_dois_enderecos() {
    let mut com_opener = Vec::new();
    for arquivo in [
        "default.json",
        "desktop.json",
        "sessao.json",
        "operacoes.json",
        "confirmacoes-midia.json",
    ] {
        let cap = json_do_projeto(&format!("capabilities/{arquivo}"));
        let ids = identificadores(&cap["permissions"]);
        if ids.iter().any(|id| id.starts_with("opener:")) {
            com_opener.push(arquivo);
            assert_eq!(
                cap["windows"],
                serde_json::json!(["main"]),
                "{arquivo}: janelas"
            );
            assert!(cap.get("webviews").is_none(), "{arquivo}: webviews");
            assert!(cap.get("remote").is_none(), "{arquivo}: remote");
            assert_eq!(
                ids,
                ["opener:allow-open-url"],
                "{arquivo}: só abrir URL permitida"
            );
            assert_eq!(
                urls_permitidas(&cap["permissions"]),
                [URL_RELEASES, URL_WHATSAPP],
                "{arquivo}: exatamente os dois endereços"
            );
        }
    }
    assert_eq!(
        com_opener,
        ["desktop.json"],
        "só desktop.json concede o opener"
    );
}

#[test]
fn a_acl_gerada_pelo_build_inclui_a_permissao_wa_me() {
    // Gerado pelo `tauri-build` no build.rs deste mesmo `cargo test` (pasta ignorada pelo git).
    let geradas = json_do_projeto("gen/schemas/capabilities.json");
    let desktop = &geradas["desktop-capability"];
    assert_eq!(desktop["windows"], serde_json::json!(["main"]));
    assert_eq!(
        urls_permitidas(&desktop["permissions"]),
        [URL_RELEASES, URL_WHATSAPP]
    );
}

#[test]
fn links_wa_me_gerados_pelo_backoffice_sao_permitidos() {
    // Formatos produzidos por `montarLinkWhatsapp` (ver tests/unit/whatsapp-link.test.ts): número com DDI 55, texto
    // codificado com `encodeURIComponent` (acentos, emoji, quebra de linha e pontuação reservada).
    for url in [
        "https://wa.me/5583999991234",
        "https://wa.me/552134567890",
        "https://wa.me/5583999991234?text=Ol%C3%A1%20mundo",
        "https://wa.me/5583999991234?text=Feliz%20anivers%C3%A1rio%20%F0%9F%8E%82%F0%9F%92%9C%E2%9C%A8",
        "https://wa.me/5583999991234?text=Oi%2C%20Ana!%0ADesconto%2010%25%20%26%20frete%3F%20Use%20%23MARIELA%20%2B%20cupom%3DVERAO",
        "https://wa.me/5583999991234?text=Ol%C3%A1%2C%20Bia!%20%F0%9F%92%9C%0AA%20equipe%20MARIELA%20deseja%20a%20voc%C3%AA%20um%20feliz%20anivers%C3%A1rio!",
    ] {
        assert!(permitida(url), "deveria ser permitida: {url}");
    }
}

#[test]
fn enderecos_fora_da_permissao_sao_recusados() {
    for url in [
        "http://wa.me/5583999991234",
        "https://wa.me.exemplo.com/5583999991234",
        "https://api.whatsapp.com/send?phone=5583999991234",
        "https://web.whatsapp.com/send?phone=5583999991234",
        "https://exemplo.com/?destino=https://wa.me/5583999991234",
        "https://WA.ME/5583999991234",
        "https://wa.me",
        "https://github.com/outra-org/mariela-backoffice/releases/x",
        "file:///C:/Windows/System32/calc.exe",
    ] {
        assert!(!permitida(url), "deveria ser recusada: {url}");
    }
}
