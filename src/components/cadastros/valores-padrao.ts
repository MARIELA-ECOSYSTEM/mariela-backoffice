/**
 * Valores iniciais dos formulários de cadastro.
 *
 * Etapa 5.9 — ficavam exportados nos próprios arquivos de diálogo; um módulo de componente que também exporta
 * valores impede o Fast Refresh de atualizar o componente isoladamente (`react-refresh/only-export-components`).
 * Os tipos continuam definidos junto ao schema zod de cada diálogo (importação só de tipo, sem ciclo em runtime).
 */
import { dataCivilNoFuso } from "@/utils/data-brasilia";
import type { AdquirenteFormValues } from "./adquirente-dialog";
import type { ClienteFormValues } from "./cliente-dialog";
import type { FornecedorFormValues } from "./fornecedor-dialog";
import type { PeriodoFormValues } from "./periodo-dialog";
import type { VendedorFormValues } from "./vendedor-dialog";
import { ENDERECO_FORM_VAZIO } from "@/utils/endereco-cliente";

export const ADQUIRENTE_VALORES_PADRAO: AdquirenteFormValues = {
  nome: "",
  ativo: true,
  observacao: "",
  celulas: {},
  pix: { tipo: "ISENTO", percentual: "", valorFixo: "" },
};

export const CLIENTE_VALORES_PADRAO: ClienteFormValues = {
  nome: "",
  foto: "",
  telefone: "",
  dataNascimento: "",
  observacao: "",
  endereco: { ...ENDERECO_FORM_VAZIO },
};

export const FORNECEDOR_VALORES_PADRAO: FornecedorFormValues = {
  nome: "",
  foto: "",
  contato: "",
  telefone: "",
  email: "",
  cnpj: "",
  instagram: "",
  observacao: "",
  cep: "",
  logradouro: "",
  numero: "",
  complemento: "",
  bairro: "",
  cidade: "",
  estado: "",
};

/**
 * Fase 8.6 (D-07) — valores iniciais de coleção/campanha calculados AO ABRIR o formulário (antes eram fixados quando o
 * módulo carregava: com o app aberto de um dia para o outro, "hoje" ficava no dia anterior) e no dia civil de
 * Brasília (antes, `toISOString()` dava o dia de UTC — depois das 21h já era o dia seguinte).
 */
export function periodoValoresPadrao(agora: Date = new Date()): PeriodoFormValues {
  const { ano, mes, dia } = dataCivilNoFuso(agora);
  const hoje = `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
  return {
    nome: "",
    descricao: "",
    inicio: hoje,
    fim: hoje,
    ativo: true,
    destaque: false,
    banner: false,
    fotoDestaque: "",
    fotoBanner: "",
  };
}

export const VENDEDOR_VALORES_PADRAO: VendedorFormValues = {
  nome: "",
  foto: "",
  telefone: "",
  dataNascimento: "",
  observacao: "",
  senha: "",
  confirmacaoSenha: "",
  ativo: true,
};
