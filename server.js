import 'dotenv/config';
import express from 'express';
import cors from 'cors';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.PROMISSE_API_KEY;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN;

app.use(cors({
  origin(origin, callback) {
    // Permite chamadas sem Origin (curl/health checks) e a origem configurada.
    if (!origin || !FRONTEND_ORIGIN || origin === FRONTEND_ORIGIN) return callback(null, true);
    return callback(new Error('Origem não autorizada pelo CORS.'));
  }
}));
app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'API de pagamentos do site de passagens' });
});

app.post('/api/pix/criar', async (req, res) => {
  try {
    if (!API_KEY || API_KEY === 'COLE_SUA_CHAVE_AQUI') {
      return res.status(503).json({ erro: 'Configure PROMISSE_API_KEY nas variáveis de ambiente do servidor.' });
    }

    // O frontend atual envia valor em reais no campo "valor".
    const valorReais = Number(req.body?.valor);
    if (!Number.isFinite(valorReais) || valorReais <= 0) {
      return res.status(400).json({ erro: 'Valor da cobrança inválido.' });
    }

    const amount = Math.round(valorReais * 100);
    if (amount < 50) {
      return res.status(400).json({ erro: 'O valor mínimo da cobrança é R$ 0,50.' });
    }

    // A PromissePay documenta Authorization sem o prefixo "Bearer".
    const resposta = await fetch('https://api.promisse.com.br/transactions', {
      method: 'POST',
      headers: {
        Authorization: API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ amount })
    });

    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) {
      console.error('Erro PromissePay:', resposta.status, dados?.code || dados?.message || 'sem detalhes');
      return res.status(resposta.status).json({
        erro: dados?.message || dados?.code || 'A PromissePay não conseguiu criar a cobrança.',
        codigo: dados?.code || null
      });
    }

    // Mantém os nomes que o script.js atual do site espera.
    return res.status(201).json({
      id: dados.id,
      status: dados.status,
      copiaECola: dados.copyPaste,
      qrCode: dados.qrCodeBase64,
      expiracao: dados.expiresAt || null
    });
  } catch (erro) {
    console.error('Falha ao criar PIX:', erro.message);
    return res.status(500).json({ erro: 'Erro interno ao comunicar com o serviço de pagamento.' });
  }
});

app.use((erro, _req, res, _next) => {
  if (erro.message?.includes('CORS')) return res.status(403).json({ erro: erro.message });
  console.error(erro);
  return res.status(500).json({ erro: 'Erro interno do servidor.' });
});

app.listen(PORT, () => console.log(`API rodando na porta ${PORT}`));
