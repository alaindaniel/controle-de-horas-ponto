# 📖 Manual do Administrador - PontoGestão Pro SaaS
> **Guia Oficial para o Dono do Sistema**  
> Escrito em linguagem simples e direta para você operar e comercializar o seu sistema sem complicação.

---

## 📌 1. Como Acessar o Sistema

O sistema está instalado e funcionando no seu servidor local (**servidor-1**), ligado 24 horas.

* **Endereço pela Internet (fase de testes pelo computador ou celular no 4G/5G):**  
  👉 **`https://alaindaniel.github.io/controle-de-horas-ponto/`**
* **Endereço direto na sua rede local (Wi-Fi da empresa/casa, funciona até sem internet):**  
  👉 **`http://192.168.1.11:3000`**

> **Observação sobre o link de testes (`alaindaniel.github.io`):** Ambos os endereços usam **exatamente o mesmo banco de dados** no seu `servidor-1`. Enquanto você ainda não tem um domínio próprio comprado, a ponte segura (HTTPS) entre o GitHub Pages e o seu servidor usa um túnel gratuito da Cloudflare. Se faltar luz e o `servidor-1` reiniciar, o endereço interno (`192.168.1.11:3000`) continua igual na hora, mas o túnel gratuito gera um código novo — basta pedir no chat *"atualize o túnel do GitHub Pages"* (ou conectar seu domínio definitivo na seção 9).

### 🔑 Seus Dados de Acesso (Administrador / Dono):
* **Usuário:** `admin` (ou seu e-mail: `alain@pontogestao.com.br`)
* **Senha do Admin:** *(Entregue diretamente na conversa particular — nunca gravada neste arquivo por segurança)*.

> Ao entrar com seu usuário de administrador, o sistema abre automaticamente o **Painel de Controle dos Assinantes (👑)**.

---

## 🏢 2. Como Cadastrar uma Loja Nova e Entregar o Acesso

Quando você fechar uma nova venda/mensalidade para uma loja ou padaria:

1. Acesse o sistema como administrador (`http://192.168.1.11:3000`).
2. No menu superior ou no painel, clique no botão azul **`➕ Cadastrar Novo Assinante`**.
3. Preencha os campos da loja:
   * **Razão Social:** Nome da empresa do cliente (ex: *Panificadora Silva Ltda*).
   * **CNPJ:** O CNPJ da empresa (com ou sem pontuação).
   * **E-mail de Contato:** E-mail do cliente (ex: *financeiro@panificadora.com.br*).
   * **Plano:** Escolha o plano (ex: *Profissional*).
   * **Valor Mensal:** O valor que o cliente paga (ex: *R$ 149,90*).
   * **Dia de Vencimento:** Data de vencimento da mensalidade (ex: *2026-12-10*).
   * **Senha Inicial:** Pode digitar uma ou deixar em branco para o sistema gerar uma senha forte automática.
4. Clique em **`Salvar Assinante`**.
5. **Entregar o acesso ao cliente:**
   * O sistema mostrará uma tela com a **Senha Gerada**. Copie essa senha.
   * Envie para o seu cliente (WhatsApp ou e-mail):
     > *"Olá! Seu sistema de ponto está pronto.  
     > **Acesso:** https://alaindaniel.github.io/controle-de-horas-ponto/  
     > **Login:** [CNPJ da loja ou e-mail]  
     > **Senha:** [A senha que você gerou]"*

---

## ⛔ 3. Como Bloquear ou Liberar uma Loja (Inadimplência)

Se uma loja atrasar o pagamento da mensalidade e passar do prazo de carência:

* **Para Bloquear:**  
  No Painel de Assinantes, localize a linha da loja e clique no botão amarelo **`🔒 Bloquear`**.  
  *O que acontece:* A loja fica com status `⛔ Bloqueado`. O cliente não consegue mais entrar e recebe a mensagem amigável: *"Acesso suspenso. Entre em contato com o suporte"*.

* **Para Liberar:**  
  Assim que o cliente fizer o PIX ou pagamento, clique no botão verde **`🔓 Liberar`**. O acesso é restabelecido na mesma hora.

---

## 📅 4. Como Mudar a Data de Vencimento

Quando o cliente pagar a mensalidade do mês:

1. No Painel de Assinantes, clique no botão **`✏️` (Editar)** ao lado do nome da loja.
2. No campo **Dia de Vencimento**, selecione a nova data (por exemplo, avance 30 dias para o próximo mês).
3. Clique em **Salvar Assinante**.

> **Dica:** O sistema já possui **5 dias de carência** automática. Se o vencimento for dia 10, o sistema só bloqueará dia 16 se você não tiver renovado a data.

---

## 🔑 5. Como Redefinir a Senha de uma Loja (Cliente esqueceu a senha)

Se o cliente esquecer a senha de acesso:

1. No Painel de Assinantes, clique no ícone **`🔑` (Redefinir Senha)** na linha da loja dele.
2. O sistema gera uma nova senha segura na hora e exibe na sua tela em destaque.
3. Clique em **`📋 Copiar Senha`** e envie para o cliente. Por segurança, a senha só é mostrada essa única vez.

---

## 👁️ 6. Como Entrar na Conta de uma Loja para Dar Suporte

Se o cliente ligar pedindo ajuda ou para você conferir um fechamento de horas:

1. No Painel de Assinantes, clique no botão azul **`👁️ Acessar`** ao lado do nome da loja.
2. O sistema entra diretamente no ambiente da loja dele, exibindo todos os colaboradores e cartões de ponto daquela loja.
3. No topo da tela aparecerá uma faixa azul: **`MODO DE SUPORTE ATIVO`**.
4. Quando terminar de ajudar o cliente, clique no botão: **`⬅️ Sair da Empresa e Voltar ao Painel Admin`**.

---

## 💾 7. Backup e Segurança dos Dados

### Como Baixar um Backup Manualmente pelo Painel:
1. No Painel do Administrador, clique no botão **`📥 Baixar Backup Global`**.
2. O navegador baixará um arquivo `.json` completo com todas as lojas, dados de funcionários, folhas de ponto e auditorias. Guarde esse arquivo no seu computador ou Google Drive.

### Backup Automático Diário no Servidor:
* O servidor faz backup **todos os dias às 03:00 da madrugada** de forma automática.
* Os backups são salvos comprimidos na pasta: `/home/alain/backups/controle-de-horas-ponto/`.
* O servidor guarda o histórico dos **últimos 30 dias** e descarta automaticamente os mais antigos para não encher o disco.

### Como Restaurar o Backup se Acontecer Algum Problema:
Se precisar restaurar o banco de dados para o estado de um backup anterior:
1. Abra o terminal e conecte no servidor:
   ```bash
   ssh alain@192.168.1.11
   ```
2. Execute o comando de restauração:
   ```bash
   /home/alain/scripts/restore-ponto.sh
   ```
   *(Ele pegará o backup mais recente automaticamente, parará o sistema com segurança, colocará o banco restaurado e subirá o sistema de volta).*

---

## ⚡ 8. O que Fazer se Faltar Luz ou o Servidor Reiniciar?

**Você não precisa fazer nada!**  
O sistema foi configurado com reinicialização automática (`restart: unless-stopped`).  
Assim que a energia voltar e o computador ligar, o Docker inicia o sistema sozinho em menos de 10 segundos.

Se por algum motivo quiser reiniciar o sistema manualmente:
```bash
ssh alain@192.168.1.11
cd /home/alain/controle-de-horas-ponto
docker compose restart
```

---

## 🌐 9. Acesso Externo pela Internet (HTTPS e Domínio Próprio)

Hoje o sistema roda perfeitamente na sua rede local em `http://192.168.1.11:3000`.  
Para seus clientes acessarem de fora (pela internet, no celular ou em casa com endereço seguro `https://ponto.seudominio.com.br`), o sistema já está **100% preparado** com Cloudflare Tunnel (sem precisar pagar IP fixo nem abrir portas no roteador).

Siga os passos descritos na conversa para conectar seu domínio gratuito na Cloudflare.
