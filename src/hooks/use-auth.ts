import { useContext } from "react";
import { AuthContext, type AuthContextValue } from "@/hooks/auth-context";

// Etapa 5.9 — o hook fica sozinho neste módulo e o provider em `auth-provider.tsx`: um módulo de componente que
// também exporta hooks impede o Fast Refresh de atualizar o componente isoladamente
// (react-refresh/only-export-components). O contexto continua isolado em `auth-context.ts`.
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth deve ser usado dentro de AuthProvider.");
  return ctx;
}
