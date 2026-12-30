import path from "node:path";
import fs from "node:fs";
import { createHash } from "node:crypto";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Gera o service worker (pwa/sw.template.js) com a lista de arquivos do
// build, para o app abrir sem internet. Ficam de fora os arquivos do banco
// de teste local (PGlite), que só servem sem Supabase configurado.
function serviceWorker(): Plugin {
  return {
    name: "service-worker-offline",
    apply: "build",
    generateBundle(_opcoes, bundle) {
      const doBuild = Object.keys(bundle)
        .filter((f) => !/\.html$/.test(f) && !/pglite|initdb|\.wasm$|\.data$|\.map$/.test(f))
        .map((f) => "/" + f);
      // arquivos de public/ (inclusive os de dentro das pastas, como as fotos das promoções)
      const publicos = (fs.readdirSync(path.resolve(__dirname, "public"), { recursive: true }) as string[])
        .map((f) => f.split(path.sep).join("/"))
        .filter((f) => !/designerSolicitacao/.test(f) && fs.statSync(path.resolve(__dirname, "public", f)).isFile())
        .map((f) => "/" + f);
      const arquivos = [...doBuild, ...publicos].sort();
      const versao = createHash("sha256").update(arquivos.join("|")).digest("hex").slice(0, 12);
      const codigo = fs
        .readFileSync(path.resolve(__dirname, "pwa/sw.template.js"), "utf8")
        .replace('"__VERSAO__"', JSON.stringify(versao))
        .replace("__ARQUIVOS__", JSON.stringify(arquivos));
      this.emitFile({ type: "asset", fileName: "sw.js", source: codigo });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  // PGlite (Postgres no navegador, usado só no modo de teste local do
  // DEU SEDE!) carrega seus próprios arquivos .wasm/.data: não pré-empacotar.
  // duas portas de entrada: o app (index.html) e a tela do motoboy
  // (entregador.html, com o manifesto das entregas para o iPhone)
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        entregador: path.resolve(__dirname, "entregador.html"),
      },
    },
  },
  optimizeDeps: {
    exclude: ["@electric-sql/pglite"],
  },
  test: {
    environment: "node",
  },
});
