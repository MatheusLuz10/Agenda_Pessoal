import { supabase } from "@/lib/supabaseClient";

// ACESSOS (0125): avisa o banco que alguém abriu o site ou as entregas. Só diz
// onde e, se a pessoa entrou, quem. Falhou ou sem internet: segue sem avisar.
const enviados = new Set<string>();

export function registrarAcesso(onde: "site" | "entregas", acesso: string | null) {
  const chave = `deusede.acesso.${onde}.${acesso ? "entrou" : "visita"}`;
  try {
    if (sessionStorage.getItem(chave)) return;
    sessionStorage.setItem(chave, "1");
  } catch {
    /* sem armazenamento: vale a trava da memória */
  }
  if (enviados.has(chave)) return;
  enviados.add(chave);
  void supabase?.rpc("deusede_site_registrar_acesso", { p_onde: onde, p_acesso: acesso }).then(
    () => undefined,
    () => undefined,
  );
}
