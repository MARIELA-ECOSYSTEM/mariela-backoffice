//! Fase 22.8.8.7 (M7) — as identidades do aplicativo, como dados puros (sem `cfg`, sem dependências). Fase 7.6.1:
//! oficial, isolado (desenvolvimento) e homologação.
//!
//! Este arquivo é compartilhado, pelo caminho, entre o crate (`ambiente.rs`) e o script de build (`build.rs`), para
//! que as travas de compilação e as de inicialização comparem exatamente os mesmos valores. Qual identidade vale no
//! binário é decidido SOMENTE pelas features `ambiente-isolado` e `ambiente-homologacao`, em `ambiente.rs`.
//!
//! Os valores OFICIAIS são exatamente os anteriores à M7 (`tauri.conf.json`, `cofre.rs`, `instancia.rs`): mudá-los
//! faria o app instalado perder o acesso à sessão e aos dados já gravados.

/// Tudo o que identifica um ambiente no Windows: o diretório de dados do WebView2 deriva do `identifier`
/// (`%LOCALAPPDATA%\<identifier>`); o alvo/usuário da credencial e o mutex são fixos no Rust.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Identidade {
    /// `identifier` do Tauri (configuração efetiva compilada no binário).
    pub identifier: &'static str,
    /// `TargetName` da credencial genérica da sessão no Windows Credential Manager.
    pub alvo_credencial: &'static str,
    /// `UserName` da credencial (fixo, sem dado pessoal).
    pub usuario_credencial: &'static str,
    /// Nome do mutex de instância única (namespace da sessão de logon).
    pub mutex: &'static str,
}

/// Produção — o aplicativo instalado.
pub const OFICIAL: Identidade = Identidade {
    identifier: "com.mariela.backoffice",
    alvo_credencial: "com.mariela.backoffice:sessao:v1",
    usuario_credencial: "mariela-backoffice",
    mutex: "Local\\com.mariela.backoffice.instancia-unica",
};

/// Ambiente de desenvolvimento ISOLADO (`bun run tauri:isolado`): nada em comum com a produção.
///
/// Fase 8.2 — este arquivo é DADO compartilhado com o `build.rs` (que precisa de todas as identidades em qualquer
/// build). No crate, `ISOLADO` só é usado com a feature `ambiente-isolado` e nos testes; no build oficial ele não tem
/// uso de propósito — o `allow` vale SÓ nessa combinação (nunca com a feature nem nos testes).
#[cfg_attr(not(any(test, feature = "ambiente-isolado")), allow(dead_code))]
pub const ISOLADO: Identidade = Identidade {
    identifier: "com.mariela.backoffice.isolado",
    alvo_credencial: "com.mariela.backoffice.isolado:sessao:v1",
    usuario_credencial: "mariela-backoffice-isolado",
    mutex: "Local\\com.mariela.backoffice.isolado.instancia-unica",
};

/// Fase 7.6.1 — HOMOLOGAÇÃO desktop (build release com a feature `ambiente-homologacao`, Backend LOCAL): nada em
/// comum com a produção nem com o isolado.
///
/// Fase 8.2 — mesmo critério de `ISOLADO`: sem uso no build oficial; o `allow` vale só fora da feature
/// `ambiente-homologacao` e fora dos testes.
#[cfg_attr(not(any(test, feature = "ambiente-homologacao")), allow(dead_code))]
pub const HOMOLOGACAO: Identidade = Identidade {
    identifier: "com.mariela.backoffice.homologacao",
    alvo_credencial: "com.mariela.backoffice.homologacao:sessao:v1",
    usuario_credencial: "mariela-backoffice-homologacao",
    mutex: "Local\\com.mariela.backoffice.homologacao.instancia-unica",
};
