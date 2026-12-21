
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;

// =====================================
// CONFIGURAÇÕES
// =====================================

app.use(cors({
  origin: process.env.FRONTEND_URL || "*"
}));

// Webhook precisa receber o corpo original
// para validar a assinatura HMAC.
app.post(
  "/webhooks/pix",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    try {
      if (!process.env.PROMISSE_WEBHOOK_SECRET) {
        return res.status(500).send("Webhook não configurado");
      }

      const assinatura = req.headers["promisse-signature"];

      const assinaturaEsperada =
        "sha256=" +
        crypto
          .createHmac("sha256", process.env.PROMISSE_WEBHOOK_SECRET)
          .update(req.body)
          .digest("hex");

      const recebida = Buffer.from(String(assinatura || ""));
      const esperada = Buffer.from(assinaturaEsperada);

      if (
        recebida.length !== esperada.length ||
        !crypto.timingSafeEqual(recebida, esperada)
      ) {
        return res.status(401).send("Assinatura inválida");
      }

      const evento = JSON.parse(req.body.toString());

      // Evento de teste enviado ao cadastrar o webhook
      if (evento.event === "webhook.test") {
        return res.sendStatus(200);
      }

      // Só tratamos confirmação de pagamento
      if (evento.event === "payment.approved") {
        const pagamento = evento.data || {};

        console.log("PAGAMENTO PIX APROVADO");
        console.log("Transação:", pagamento.id);
        console.log("Valor em centavos:", pagamento.amount);

        // Aviso opcional no Discord.
        // Só é enviado depois da validação da assinatura.
        if (process.env.DISCORD_WEBHOOK_URL) {
          await fetch(process.env.DISCORD_WEBHOOK_URL, {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              content:
                "Pagamento Pix confirmado!\n" +
                "Transação: " + pagamento.id + "\n" +
                "Valor: R$ " +
                (Number(pagamento.amount) / 100).toFixed(2).replace(".", ",")
            })
          });
        }
      }

      return res.sendStatus(200);

    } catch (erro) {
      console.error("Erro no webhook:", erro);
      return res.sendStatus(400);
    }
  }
);

// JSON normal para as outras rotas
app.use(express.json({ limit: "100kb" }));

// =====================================
// VIAGENS E PREÇOS
// =====================================

// Valores demonstrativos.
// Altere esta tabela quando cadastrar suas viagens reais.
const viagens = {
  1: {
    origem: "Itapetinga",
    destino: "Salvador",
    empresa: "Viação Exemplo",
    preco: 12000
  },

  2: {
    origem: "Itapetinga",
    destino: "Salvador",
    empresa: "Expresso Demonstrativo",
    preco: 9500
  },

  3: {
    origem: "Itapetinga",
    destino: "Vitória da Conquista",
    empresa: "Viação Exemplo",
    preco: 4500
  }
};

// =====================================
// ROTA INICIAL
// =====================================

app.get("/", (req, res) => {
  res.json({
    mensagem: "Servidor de passagens funcionando!",
    status: "online"
  });
});

// =====================================
// CRIAR COBRANÇA PIX
// =====================================

app.post("/api/pix/criar", async (req, res) => {
  try {
    if (!process.env.PROMISSE_API_KEY) {
      return res.status(500).json({
        erro: "Chave da PromissePay não configurada."
      });
    }

    const { viagem, passageiro, quantidade } = req.body;

    if (!viagem || !viagem.id) {
      return res.status(400).json({
        erro: "ID da viagem não informado."
      });
    }

    if (!passageiro || !passageiro.nome) {
      return res.status(400).json({
        erro: "Dados do passageiro não informados."
      });
    }

    const viagemOficial = viagens[Number(viagem.id)];

    if (!viagemOficial) {
      return res.status(400).json({
        erro: "Viagem não encontrada."
      });
    }

    const numeroPassageiros = Number(quantidade);

    if (
      !Number.isInteger(numeroPassageiros) ||
      numeroPassageiros < 1 ||
      numeroPassageiros > 6
    ) {
      return res.status(400).json({
        erro: "Quantidade de passageiros inválida."
      });
    }

    // O preço é calculado pelo servidor.
    // Não confiamos no valor enviado pelo navegador.
    const valorTotal =
      viagemOficial.preco * numeroPassageiros;

    if (valorTotal < 50) {
      return res.status(400).json({
        erro: "Valor mínimo da cobrança não atingido."
      });
    }

    const dadosCobranca = {
      amount: valorTotal
    };

    // URL do webhook será incluída quando o servidor
    // estiver publicado e a variável BASE_URL configurada.
    if (process.env.BASE_URL) {
      dadosCobranca.webhook =
        process.env.BASE_URL + "/webhooks/pix";
    }

    const resposta = await fetch(
      "https://api.promisse.com.br/transactions",
      {
        method: "POST",
        headers: {
          "Authorization": process.env.PROMISSE_API_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(dadosCobranca)
      }
    );

    const dados = await resposta.json();

    if (!resposta.ok) {
      console.error("Erro PromissePay:", dados);

      return res.status(502).json({
        erro: "A PromissePay não conseguiu criar a cobrança.",
        detalhes: dados
      });
    }

    return res.status(201).json({
      status: dados.status,
      transacaoId: dados.id,
      qrCode: dados.qrCodeBase64,
      copiaECola: dados.copyPaste,
      expiracao: dados.expiresAt,
      valor: dados.amount
    });

  } catch (erro) {
    console.error("Erro ao criar Pix:", erro);

    return res.status(500).json({
      erro: "Erro interno ao criar cobrança Pix."
    });
  }
});

// =====================================
// INICIAR SERVIDOR
// =====================================

app.listen(PORT, () => {
  console.log("Servidor iniciado na porta " + PORT);
});
