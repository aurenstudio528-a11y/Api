
import 'dotenv/config';
import express from 'express';
import cors from 'cors';

const app = express();

const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.PROMISSE_API_KEY;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN;

app.use(cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);

    if (FRONTEND_ORIGIN && origin === FRONTEND_ORIGIN) {
      return callback(null, true);
    }

    return callback(new Error('Origem não autorizada pelo CORS.'));
  }
}));

app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'API de pagamentos do site de passagens'
  });
});

app.post('/api/pix/criar', async (req, res) => {
  try {
    if (!API_KEY) {
      return res.status(503).json({
        message: 'Chave da PromissePay não configurada.'
      });
    }

    const valorReais = Number(req.body?.valor);

    if (!Number.isFinite(valorReais) || valorReais <= 0) {
      return res.status(400).json({
        message: 'Valor da cobrança inválido.'
      });
    }

    const amount = Math.round(valorReais * 100);

    if (amount < 50) {
      return res.status(400).json({
        message: 'O valor mínimo é R$ 0,50.'
      });
    }

    const resposta = await fetch(
      'https://api.promisse.com.br/transactions',
      {
        method: 'POST',
        headers: {
          Authorization: API_KEY,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ amount })
      }
    );

    const dados = await resposta.json().catch(() => ({}));

    if (!resposta.ok) {
      console.error('Erro PromissePay:', resposta.status, dados);

      return res.status(resposta.status).json({
        message:
          dados?.message ||
          dados?.code ||
          'Não foi possível criar a cobrança PIX.',
        codigo: dados?.code || null
      });
    }

    if (!dados.copyPaste || !dados.qrCodeBase64) {
      console.error('Resposta inesperada da PromissePay:', dados);

      return res.status(502).json({
        message: 'A resposta da PromissePay não contém os dados do PIX.'
      });
    }

    return res.status(201).json({
      id: dados.id,
      status: dados.status,
      copiaECola: dados.copyPaste,
      qrCode: dados.qrCodeBase64,
      expiracao: dados.expiresAt || null
    });

  } catch (erro) {
    console.error('Falha ao criar PIX:', erro);

    return res.status(500).json({
      message: 'Erro interno ao comunicar com o serviço de pagamento.'
    });
  }
});

app.use((erro, _req, res, _next) => {
  if (erro.message?.includes('CORS')) {
    return res.status(403).json({
      message: erro.message
    });
  }

  console.error(erro);

  return res.status(500).json({
    message: 'Erro interno do servidor.'
  });
});

app.listen(PORT, () => {
  console.log(`API rodando na porta ${PORT}`);
});
