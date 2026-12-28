import { useCallback, useEffect, useRef } from "react";

const SELETOR_DIALOGO_ABERTO =
  '[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]';

/** Há um diálogo (Radix Dialog/AlertDialog) aberto na página? */
function haDialogoAberto(): boolean {
  return typeof document !== "undefined" && document.querySelector(SELETOR_DIALOGO_ABERTO) !== null;
}

/**
 * Menu de ações (Radix DropdownMenu) cujos itens podem abrir um diálogo.
 *
 * Causa comprovada (endereco-cliente, coleções, campanhas, produtos): depois de escolher um item que abre um diálogo, o
 * menu continua montado durante a animação de saída e ainda move o foco — foca o próprio menu quando o overlay do
 * diálogo cobre o item (`pointerleave` → `onItemLeave`) e devolve o foco ao botão "Ações" ao fechar
 * (`onCloseAutoFocus`). A trava de foco do diálogo traz o foco de volta, mas as teclas digitadas nesse intervalo se
 * perdem (ex.: "Cabo Branco" virava "bo Branco").
 *
 * Regras:
 *  - o menu só deixa de mexer no foco quando a escolha ABRIU um diálogo (o diálogo passa a ser o dono do foco);
 *  - item que não abre diálogo (ex.: ativar/inativar) e fechar o menu sem escolher (Esc, clique fora) mantêm o padrão
 *    do Radix: o foco volta ao botão "Ações";
 *  - quando o diálogo aberto pela escolha fecha e o foco ficou no documento (o Radix só devolve o foco a um
 *    `DialogTrigger`, e estes diálogos são abertos pelo menu), o foco volta ao botão "Ações" — se ele ainda existir
 *    (ex.: o item excluído some com o botão) e se o foco não foi para outro lugar (ex.: Esc já o devolveu).
 */
export function useFocoMenuAcoes<T extends HTMLElement = HTMLButtonElement>() {
  const escolheu = useRef(false);
  const gatilhoRef = useRef<T | null>(null);
  const observador = useRef<MutationObserver | null>(null);

  useEffect(() => () => observador.current?.disconnect(), []);

  /** Depois que o diálogo aberto pela escolha fechar: foco perdido no documento → volta ao botão "Ações". */
  const devolverFocoQuandoDialogoFechar = useCallback(() => {
    observador.current?.disconnect();
    const conferir = () => {
      if (haDialogoAberto()) return;
      // Fechando (animação de saída): o foco ainda está DENTRO do diálogo — espera ele desmontar para decidir.
      if (document.activeElement?.closest('[role="dialog"],[role="alertdialog"]')) return;
      observador.current?.disconnect();
      observador.current = null;
      const gatilho = gatilhoRef.current;
      const ativo = document.activeElement;
      if (gatilho?.isConnected && (ativo === null || ativo === document.body)) gatilho.focus();
    };
    observador.current = new MutationObserver(conferir);
    observador.current.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-state"],
    });
  }, []);

  /** `onOpenChange` do DropdownMenu: cada abertura começa sem escolha. */
  const aoMudarAbertura = useCallback((aberto: boolean) => {
    if (aberto) escolheu.current = false;
  }, []);

  /** Envolve a ação de um item (`onSelect`/`onClick`). */
  const escolher = useCallback(
    (acao: () => void) => () => {
      escolheu.current = true;
      acao();
    },
    [],
  );

  /** `onCloseAutoFocus` (conteúdo) e `onPointerLeave` (itens): não mover o foco se a escolha abriu um diálogo. */
  const naoDisputarFocoComDialogo = useCallback((evento: { preventDefault: () => void }) => {
    if (escolheu.current && haDialogoAberto()) evento.preventDefault();
  }, []);

  /** `onCloseAutoFocus` do conteúdo: além de não disputar o foco, acompanha o fechamento do diálogo aberto. */
  const aoFecharMenu = useCallback(
    (evento: { preventDefault: () => void }) => {
      if (escolheu.current && haDialogoAberto()) {
        evento.preventDefault();
        devolverFocoQuandoDialogoFechar();
      }
    },
    [devolverFocoQuandoDialogoFechar],
  );

  return { gatilhoRef, aoMudarAbertura, escolher, naoDisputarFocoComDialogo, aoFecharMenu };
}
