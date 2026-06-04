import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { Client } from "pg";
import mysql from "mysql2/promise";
import { GoogleGenAI } from "@google/genai";

async function startServer() {
  const app = express();
  const PORT = 3000;

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      }
    }
  });

  app.use(express.json({ limit: "50mb" }));

  // API Endpoints
  
  app.post("/api/gemini/insights", async (req, res) => {
    const { kpis, predData, monthlyGoal } = req.body;
    if (!kpis || !predData) {
      return res.status(400).json({ success: false, error: "KPIs and Prediction Data required." });
    }
    
    try {
      const prompt = `
      Analise o seguinte resumo de modelo preditivo (Regressão Linear) de um pipeline de BI de faturamento de uma empresa:
      - Faturamento Total Histórico: R$ ${kpis.faturamentoTotal.toFixed(2)}
      - Faturamento Projetado próximos 30 dias: R$ ${kpis.faturamentoProjetado30Dias.toFixed(2)}
      - Meta Comercial do Mês: ${monthlyGoal && monthlyGoal > 0 ? `R$ ${monthlyGoal.toFixed(2)}` : 'Não definida'}
      - Tendência de Curva (Slope): ${predData.slope.toFixed(2)} por dia (${predData.slope >= 0 ? "Crescente" : "Decrescente"})
      - R² (Aderência do Modelo): ${(predData.r2 * 100).toFixed(1)}%
      
      Atue como um analista sênior de inteligência de negócios. Escreva um diagnóstico curto, objetivo e analítico com 3 tópicos importantes (bullet points) com recomendações acionáveis com base nessas métricas para maximizar receita e minimizar riscos. 
      ${monthlyGoal && kpis.faturamentoProjetado30Dias < monthlyGoal * 0.85 
        ? "CRÍTICO: A projeção está abaixo da zona de segurança (<85% da meta)! Dedique o PRIMEIRO TÓPICO INTEIRO a sugerir ações comerciais agressivas e pragmáticas para reversão desse gap de faturamento focadas nas alavancas de conversão."
        : monthlyGoal && kpis.faturamentoProjetado30Dias >= monthlyGoal
        ? "A projeção aponta atingimento da meta mensal com segurança. Foque os tópicos em escalabilidade e manutenção saudável da base."
        : ""}
      Retorne APENAS o relatorio em formato Markdown estruturado, sendo direto e em tom corporativo sênior.`;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
        config: {
          systemInstruction: "Aja como um analista de dados especialista focado em maximizar o faturamento."
        }
      });
      
      res.json({ success: true, insight: response.text });
    } catch (err: any) {
      const errorMessage = err?.message || JSON.stringify(err) || "";
      
      if (err?.status === 429 || errorMessage.includes("Quota") || errorMessage.includes("429") || errorMessage.includes("rate limit") || errorMessage.includes("ResourceExhausted") || errorMessage.includes("RESOURCE_EXHAUSTED")) {
        return res.json({ 
          success: true, 
          insight: "⚠️ **Aviso de Sistema: Quota Excedida do Gemini**\n\nO limite de requisições da Inteligência Artificial gratuita foi excedido momentaneamente. Suas simulações e dados projetivos regressivos continuam operando com sucesso! Retorne em alguns minutos para gerar novos insights em texto textual." 
        });
      }

      console.error(err);
      res.status(500).json({ success: false, error: "Failed to generate AI insights."});
    }
  });

  app.post("/api/ingest/db", async (req, res) => {
    const { type, connectionString, query } = req.body;
    
    if (!connectionString || !query) {
      return res.status(400).json({ success: false, error: "Parâmetros connectionString e query são obrigatórios." });
    }

    try {
      let rows = [];
      if (type === "postgres") {
        const client = new Client({ connectionString });
        await client.connect();
        const result = await client.query(query);
        rows = result.rows;
        await client.end();
      } else if (type === "mysql") {
        const connection = await mysql.createConnection(connectionString);
        const [result] = await connection.execute(query);
        rows = result as any[];
        await connection.end();
      } else {
        return res.status(400).json({ success: false, error: "Tipo de banco de dados não suportado." });
      }
      
      // Expected columns: Data, Produto, Quantidade, Valor_Total
      // If fields are missing but have similar names or different casing, we should ideally handle it,
      // but returning raw results allows the frontend to map or throw validation errors.
      res.json({ success: true, data: rows });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message || "Erro desconhecido ao conectar ao banco." });
    }
  });

  // Google Sheets Proxy (simple implementation for public sheets fetching CSV format)
  // Standard format: https://docs.google.com/spreadsheets/d/{ID}/export?format=csv&gid={GID}
  app.post("/api/ingest/sheets", async (req, res) => {
    const { url } = req.body;
    if (!url) {
      return res.status(400).json({ success: false, error: "O URL do Google Sheets é obrigatório." });
    }

    try {
      // Extract Google Sheet ID and GID
      const regex = /spreadsheets\/d\/([a-zA-Z0-9-_]+)/;
      const match = url.match(regex);
      if (!match) {
        return res.status(400).json({ success: false, error: "URL do Google Sheets inválido." });
      }
      const sheetId = match[1];

      let gid = "0";
      const gidMatch = url.match(/gid=([0-9]+)/);
      if (gidMatch) {
        gid = gidMatch[1];
      }

      const exportUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`;
      const response = await fetch(exportUrl);
      
      if (!response.ok) {
        throw new Error(`Erro ao acessar planilha. O Google Sheets sinalizou status: ${response.status}. Certifique-se de que a planilha está configurada como 'Qualquer pessoa com o link pode ver'.`);
      }
      
      const csvData = await response.text();
      res.json({ success: true, csv: csvData });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server HTTP Express rodando na porta ${PORT} conectado com Vite!`);
  });
}

startServer();
