# Meu mês

App pessoal (PWA) para controlar entradas, saídas e dívidas do mês. Sem login e sem servidor: os dados ficam no navegador do aparelho. Use "Baixar backup" de vez em quando.

Site estático puro (HTML, CSS e JS), sem etapa de build.

## Testar localmente
    python3 -m http.server 8000
Abra http://localhost:8000

## Publicar
    git init && git add . && git commit -m "primeira versão"
    git branch -M main
    git remote add origin <URL-DO-SEU-REPOSITORIO>
    git push -u origin main
Na Vercel: Add New > Project > importe o repositório. Framework Preset: Other. Deixe Build Command e Output Directory em branco e clique em Deploy.
