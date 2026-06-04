/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { SalesRecord, CleanedSalesRecord, GroupedDailyRevenue, PredictionResult, SalesKPIs } from "../types";

/**
 * Parses and cleans a CSV string containing sales historical data.
 * Columns required: Data, Produto, Quantidade, Valor_Total
 */
export function processAndCleanCSV(csvText: string): {
  cleanedRecords: CleanedSalesRecord[];
  duplicatesRemoved: number;
  nullsHandled: number;
  parsingErrors: string[];
} {
  const parsingErrors: string[] = [];
  let duplicatesRemoved = 0;
  let nullsHandled = 0;

  if (!csvText || !csvText.trim()) {
    parsingErrors.push("O arquivo CSV está vazio.");
    return { cleanedRecords: [], duplicatesRemoved: 0, nullsHandled: 0, parsingErrors };
  }

  // Split into lines
  const lines = csvText.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0);
  if (lines.length < 2) {
    parsingErrors.push("O arquivo deve conter pelo menos o cabeçalho e uma linha de dados.");
    return { cleanedRecords: [], duplicatesRemoved: 0, nullsHandled: 0, parsingErrors };
  }

  // Detect separator: comma or semicolon
  const headerLine = lines[0];
  let separator = ",";
  if (headerLine.includes(";")) {
    separator = ";";
  }

  // Parse headers
  const rawHeaders = headerLine.split(separator).map(h => h.trim().replace(/^["']|["']$/g, ""));
  
  // Find column indices (case insensitive and accepting basic variations)
  const mapColIndex = (names: string[]): number => {
    return rawHeaders.findIndex(header => 
      names.some(name => header.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") === name)
    );
  };

  const dateOffset = mapColIndex(["data", "date", "periodo", "dia"]);
  const productOffset = mapColIndex(["produto", "product", "item", "descriçao", "descricao"]);
  const quantityOffset = mapColIndex(["quantidade", "qtd", "quantity", "volume"]);
  const totalOffset = mapColIndex(["valor_total", "valortotal", "valor", "total", "faturamento", "receita"]);

  // Validation of headers
  if (dateOffset === -1 || productOffset === -1 || quantityOffset === -1 || totalOffset === -1) {
    parsingErrors.push(
      `Estrutura de colunas inválida. Certifique-se de que o CSV possui as colunas: 'Data', 'Produto', 'Quantidade' e 'Valor_Total'. Colunas identificadas: [${rawHeaders.join(", ")}]`
    );
    return { cleanedRecords: [], duplicatesRemoved: 0, nullsHandled: 0, parsingErrors };
  }

  const rawRows: CleanedSalesRecord[] = [];
  const seenLines = new Set<string>();

  for (let i = 1; i < lines.length; i++) {
    const currentLine = lines[i];
    // Split columns respecting raw separator (simple splitter, adequate for tabular numeric data)
    const columns = currentLine.split(separator).map(col => col.trim().replace(/^["']|["']$/g, ""));

    if (columns.length < Math.max(dateOffset, productOffset, quantityOffset, totalOffset) + 1) {
      // Inline record mismatch, skip or report
      continue;
    }

    // Deduplication check
    const rowString = columns.join("||");
    if (seenLines.has(rowString)) {
      duplicatesRemoved++;
      continue;
    }
    seenLines.add(rowString);

    // 1. Parse Date (Pilar 2)
    const rawDateStr = columns[dateOffset];
    if (!rawDateStr) {
      nullsHandled++;
      continue;
    }

    // Handle brazilian date format DD/MM/YYYY or standard YYYY-MM-DD
    let parsedDate: Date;
    if (rawDateStr.includes("/")) {
      const parts = rawDateStr.split("/");
      if (parts.length === 3) {
        let day = parseInt(parts[0], 10);
        let month = parseInt(parts[1], 10) - 1; // JS Months are 0-11
        let year = parseInt(parts[2], 10);
        if (year < 100) year += 2000; // general century patch
        parsedDate = new Date(year, month, day);
      } else {
        parsedDate = new Date(rawDateStr);
      }
    } else {
      parsedDate = new Date(rawDateStr);
    }

    if (isNaN(parsedDate.getTime())) {
      // Invalid date formats skipped
      continue;
    }

    // Format date consistently as YYYY-MM-DD
    const yyyy = parsedDate.getFullYear();
    const mm = String(parsedDate.getMonth() + 1).padStart(2, "0");
    const dd = String(parsedDate.getDate()).padStart(2, "0");
    const formattedDateStr = `${yyyy}-${mm}-${dd}`;

    // 2. Parse Product (Pilar 2: replace null with "Produto Não Identificado")
    let rawProduct = columns[productOffset];
    if (!rawProduct || rawProduct.trim() === "") {
      rawProduct = "Produto Não Identificado";
      nullsHandled++;
    }

    // 3. Parse Quantity (Pilar 2: replace null with 0)
    let rawQtyStr = columns[quantityOffset];
    let quantity = parseInt(rawQtyStr, 10);
    if (isNaN(quantity)) {
      quantity = 0;
      nullsHandled++;
    }

    // 4. Parse Valor_Total (Pilar 2: handle localized decimals like '133,50' to '133.50', replace null with 0)
    let rawTotalStr = columns[totalOffset] || "";
    // Clean currency signs, spaces
    rawTotalStr = rawTotalStr.replace(/[R$\s]/g, "");
    // Convert decimal comma to dot if comma is present and no dot is present, or comma is after dot
    if (rawTotalStr.includes(",") && !rawTotalStr.includes(".")) {
      rawTotalStr = rawTotalStr.replace(",", ".");
    } else if (rawTotalStr.includes(",") && rawTotalStr.includes(".")) {
      // Thousands separator like 1.250,50 -> remove dot then replace comma to dot
      rawTotalStr = rawTotalStr.replace(/\./g, "").replace(",", ".");
    }
    
    let valorTotal = parseFloat(rawTotalStr);
    if (isNaN(valorTotal)) {
      valorTotal = 0;
      nullsHandled++;
    }

    rawRows.push({
      data: parsedDate,
      dataStr: formattedDateStr,
      produto: rawProduct,
      quantidade: quantity,
      valorTotal: valorTotal
    });
  }

  // Sort rows chronologically for plotting and linear regression safety
  rawRows.sort((a, b) => a.data.getTime() - b.data.getTime());

  return {
    cleanedRecords: rawRows,
    duplicatesRemoved,
    nullsHandled,
    parsingErrors
  };
}

/**
 * Calculates high-level financial KPIs.
 */
export function calculateKPIs(cleanedRecords: CleanedSalesRecord[]): SalesKPIs {
  if (cleanedRecords.length === 0) {
    return {
      faturamentoTotal: 0,
      ticketMedio: 0,
      quantidadeVendas: 0,
      produtoMaisVendido: "Nenhum",
      faturamentoProjetado30Dias: 0,
      rankingProdutos: [],
      faturamento30d: 0,
      deltaFaturamento: null,
      ticketMedio30d: 0,
      deltaTicketMedio: null,
      quantidade30d: 0,
      deltaQuantidade: null,
      faturamentoPorDiaSemana: []
    };
  }

  // Faturamento Total
  const faturamentoTotal = cleanedRecords.reduce((sum, r) => sum + r.valorTotal, 0);

  // Ticket Médio (Por Pedido Diário / Venda do Dia)
  const diasUnicosGeral = new Set(cleanedRecords.map(r => r.dataStr)).size;
  const ticketMedio = diasUnicosGeral > 0 ? faturamentoTotal / diasUnicosGeral : 0;

  // Quantidade de Vendas (soma de todas as quantidades)
  const quantidadeVendas = cleanedRecords.reduce((sum, r) => sum + r.quantidade, 0);

  // Produto mais vendido e ranking de produtos group-by
  const productData: Record<string, { faturamento: number, quantidade: number }> = {};
  
  const maxDate = new Date(Math.max(...cleanedRecords.map(r => r.data.getTime())));
  const minDate30d = new Date(maxDate);
  minDate30d.setDate(minDate30d.getDate() - 30);
  
  const minDate60d = new Date(minDate30d);
  minDate60d.setDate(minDate60d.getDate() - 30);

  let faturamento30d = 0;
  let quantidade30d = 0;
  const setDias30d = new Set<string>();

  let faturamentoPrev30d = 0;
  let quantidadePrev30d = 0;
  const setDiasPrev30d = new Set<string>();

  const faturamentoPorDiaSemanaMap: Record<number, number> = {
    0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0
  };

  cleanedRecords.forEach(r => {
    faturamentoPorDiaSemanaMap[r.data.getDay()] += r.valorTotal;

    if (r.data >= minDate30d && r.data <= maxDate) {
      faturamento30d += r.valorTotal;
      quantidade30d += r.quantidade;
      setDias30d.add(r.dataStr);
    } else if (r.data >= minDate60d && r.data < minDate30d) {
      faturamentoPrev30d += r.valorTotal;
      quantidadePrev30d += r.quantidade;
      setDiasPrev30d.add(r.dataStr);
    }

    if (!productData[r.produto]) {
      productData[r.produto] = { faturamento: 0, quantidade: 0 };
    }
    productData[r.produto].faturamento += r.valorTotal;
    productData[r.produto].quantidade += r.quantidade;
  });

  const getDelta = (curr: number, prev: number) => {
    if (prev === 0) return curr > 0 ? 100 : null;
    return ((curr - prev) / prev) * 100;
  }

  const deltaFaturamento = getDelta(faturamento30d, faturamentoPrev30d);
  
  const diasUnicos30d = setDias30d.size;
  const diasUnicosPrev30d = setDiasPrev30d.size;

  const ticketMedio30d = diasUnicos30d > 0 ? faturamento30d / diasUnicos30d : 0;
  const ticketMedioPrev30d = diasUnicosPrev30d > 0 ? faturamentoPrev30d / diasUnicosPrev30d : 0;
  const deltaTicketMedio = getDelta(ticketMedio30d, ticketMedioPrev30d);

  const deltaQuantidade = getDelta(quantidade30d, quantidadePrev30d);

  const diasSemanaNomes = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  const faturamentoPorDiaSemana = [0, 1, 2, 3, 4, 5, 6].map(diaIndex => ({
    dia: diasSemanaNomes[diaIndex],
    faturamento: faturamentoPorDiaSemanaMap[diaIndex]
  }));

  const rankingProdutos = Object.keys(productData).map(prod => ({
    produto: prod,
    faturamento: productData[prod].faturamento,
    quantidade: productData[prod].quantidade
  })).sort((a, b) => b.faturamento - a.faturamento);

  const produtoMaisVendido = rankingProdutos.length > 0 ? rankingProdutos[0].produto : "Nenhum";

  return {
    faturamentoTotal,
    ticketMedio,
    quantidadeVendas,
    produtoMaisVendido,
    faturamentoProjetado30Dias: 0, // Will be set after running projection
    rankingProdutos,
    faturamento30d,
    deltaFaturamento,
    ticketMedio30d,
    deltaTicketMedio,
    quantidade30d,
    deltaQuantidade,
    faturamentoPorDiaSemana
  };
}

import MLR from 'ml-regression-multivariate-linear';

/**
 * Generates Ordinary Least Squares (OLS) Linear Regression model.
 * Fits on daily aggregated revenue data with seasonality dummy variables (weekday).
 * Filters outliers using IQR method.
 */
export function runPredictiveModel(cleanedRecords: CleanedSalesRecord[]): PredictionResult {
  if (cleanedRecords.length === 0) {
    return { historical: [], projected: [], slope: 0, intercept: 0, r2: 0 };
  }

  // Group revenue by date
  const groupedMap: Record<string, { totalRevenue: number; totalQuantity: number; dateObject: Date }> = {};
  cleanedRecords.forEach(r => {
    if (!groupedMap[r.dataStr]) {
      groupedMap[r.dataStr] = { totalRevenue: 0, totalQuantity: 0, dateObject: r.data };
    }
    groupedMap[r.dataStr].totalRevenue += r.valorTotal;
    groupedMap[r.dataStr].totalQuantity += r.quantidade;
  });

  // Convert to ordered historical daily data list
  const historicalDays: GroupedDailyRevenue[] = Object.keys(groupedMap).map(dateStr => {
    const entry = groupedMap[dateStr];
    return {
      dateStr,
      timestamp: entry.dateObject.getTime(),
      rawDate: entry.dateObject,
      revenue: parseFloat(entry.totalRevenue.toFixed(2)),
      quantity: entry.totalQuantity,
      isProjected: false
    };
  });

  // Sort historical days chronologically
  historicalDays.sort((a, b) => a.timestamp - b.timestamp);
  const N_raw = historicalDays.length;
  if (N_raw < 2) {
    return { historical: historicalDays, projected: [], slope: 0, intercept: 0, r2: 0 };
  }

  // Outlier detection using IQR
  const revenues = historicalDays.map(d => d.revenue).sort((a, b) => a - b);
  const q1 = revenues[Math.floor(revenues.length * 0.25)] || 0;
  const q3 = revenues[Math.floor(revenues.length * 0.75)] || 0;
  const iqr = q3 - q1;
  const lowerBoundIQR = q1 - 1.5 * iqr;
  const upperBoundIQR = q3 + 1.5 * iqr;

  // Filter valid days for model training
  const validDays = historicalDays.filter(d => d.revenue >= lowerBoundIQR && d.revenue <= upperBoundIQR);
  const N = validDays.length;

  if (N < 2) {
    return { historical: historicalDays, projected: [], slope: 0, intercept: 0, r2: 0 };
  }

  const T0 = historicalDays[0].timestamp;
  const msInDay = 24 * 60 * 60 * 1000;

  const getFeatures = (dayTimestamp: number, dateObj: Date) => {
    const elapsedDays = (dayTimestamp - T0) / msInDay;
    const day = dateObj.getDay(); // 0 is Sunday
    return [
      elapsedDays,
      day === 0 ? 1 : 0,
      day === 1 ? 1 : 0,
      day === 2 ? 1 : 0,
      day === 3 ? 1 : 0,
      day === 4 ? 1 : 0,
      day === 5 ? 1 : 0
    ];
  };

  const X = validDays.map(day => getFeatures(day.timestamp, day.rawDate));
  const Y = validDays.map(day => [day.revenue]);

  let mlr;
  try {
    mlr = new MLR(X, Y);
  } catch (err) {
    // Fallback if MLR fails (e.g. collinearity)
    return { historical: historicalDays, projected: [], slope: 0, intercept: 0, r2: 0 };
  }

  let ssTot = 0;
  let ssRes = 0;
  const meanY = Y.reduce((sum, val) => sum + val[0], 0) / N;
  const predictions = mlr.predict(X);

  for (let i = 0; i < N; i++) {
    ssTot += Math.pow(Y[i][0] - meanY, 2);
    ssRes += Math.pow(Y[i][0] - predictions[i][0], 2);
  }
  const r2 = ssTot !== 0 ? 1 - ssRes / ssTot : 1;
  const stdError = Math.sqrt(ssRes / Math.max(1, N - X[0].length - 1));

  historicalDays.forEach(day => {
    const features = getFeatures(day.timestamp, day.rawDate);
    const predVal = mlr.predict([features])[0][0];
    day.predictedRevenue = parseFloat(predVal.toFixed(2));
    day.lowerBound = parseFloat(Math.max(0, predVal - stdError).toFixed(2));
    day.upperBound = parseFloat((predVal + stdError).toFixed(2));
  });

  const lastHistoricalDay = historicalDays[N_raw - 1];
  const projectedDays: GroupedDailyRevenue[] = [];

  const totalHistRev = historicalDays.reduce((sum, h) => sum + h.revenue, 0);
  const totalHistQty = historicalDays.reduce((sum, h) => sum + h.quantity, 0);
  const pricePerUnit = totalHistQty > 0 ? totalHistRev / totalHistQty : 0;

  const maxProjectionSteps = Math.min(30, N_raw);
  for (let step = 1; step <= maxProjectionSteps; step++) {
    const nextDate = new Date(lastHistoricalDay.rawDate);
    nextDate.setDate(nextDate.getDate() + step);

    const yyyy = nextDate.getFullYear();
    const mm = String(nextDate.getMonth() + 1).padStart(2, "0");
    const dd = String(nextDate.getDate()).padStart(2, "0");
    const projectedDateStr = `${yyyy}-${mm}-${dd}`;

    const features = getFeatures(nextDate.getTime(), nextDate);
    let predVal = mlr.predict([features])[0][0];
    if (predVal < 0) predVal = 0;
    
    const projQty = pricePerUnit > 0 ? Math.round(predVal / pricePerUnit) : 0;

    projectedDays.push({
      dateStr: projectedDateStr,
      timestamp: nextDate.getTime(),
      rawDate: nextDate,
      revenue: parseFloat(predVal.toFixed(2)),
      quantity: projQty,
      isProjected: true,
      predictedRevenue: parseFloat(predVal.toFixed(2)),
      lowerBound: parseFloat(Math.max(0, predVal - stdError).toFixed(2)),
      upperBound: parseFloat((predVal + stdError).toFixed(2))
    });
  }

  const slope = (mlr.weights && mlr.weights[0] && Array.isArray(mlr.weights[0])) ? mlr.weights[0][0] : 0;
  const interceptIndex = mlr.weights ? mlr.weights.length - 1 : 0;
  const intercept = (mlr.weights && mlr.weights[interceptIndex] && Array.isArray(mlr.weights[interceptIndex])) ? mlr.weights[interceptIndex][0] : 0;

  let r2Interpretation = "Alta correlação";
  if (r2 < 0.3) {
    r2Interpretation = "Dados muito dispersos";
  } else if (r2 <= 0.7) {
    r2Interpretation = "Tendência moderada";
  }

  let confidenceWarning: string | undefined = undefined;
  if (N_raw < 14) {
    confidenceWarning = "Projeção com baixa confiança devido ao histórico curto (< 14 dias)";
  }

  return {
    historical: historicalDays,
    projected: projectedDays,
    slope,
    intercept,
    r2,
    r2Interpretation,
    confidenceWarning
  };
}

/**
 * Generates an optimized, robust Brazilian-Portuguese formatted report
 * detailing historical vs predictive indicators.
 */
export function generateTXTReport(
  kpis: SalesKPIs,
  predResult: PredictionResult,
  filename = "Antecipa_Relatorio_Negocios.txt"
): { txtContent: string; filename: string } {
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val);
  };

  const trendText = predResult.slope > 0 
    ? `CRESCENTE (+${formatCurrency(predResult.slope)} adicionados por dia de tendência)` 
    : predResult.slope < 0 
      ? `DECRESCENTE (${formatCurrency(predResult.slope)} por dia de tendência)`
      : "ESTÁVEL";

  const numHistoricalDays = predResult.historical.length;
  const numProjectedDays = predResult.projected.length;

  const totalHistoricoMedioPorDia = numHistoricalDays > 0 
    ? predResult.historical.reduce((sum, h) => sum + h.revenue, 0) / numHistoricalDays 
    : 0;

  const totalProjetadoMedioPorDia = numProjectedDays > 0 
    ? predResult.projected.reduce((sum, p) => sum + p.revenue, 0) / numProjectedDays 
    : 0;

  const growthExpectation = totalHistoricoMedioPorDia > 0 
    ? ((totalProjetadoMedioPorDia - totalHistoricoMedioPorDia) / totalHistoricoMedioPorDia) * 100 
    : 0;

  const txtContent = `======================================================================
ANTECIPA.IO - BOLETIM ANALÍTICO DE BUSINESS INTELLIGENCE PREDITIVO
O futuro das suas vendas com 30 dias de antecedência.
Geração: ${new Date().toLocaleDateString("pt-BR")} ${new Date().toLocaleTimeString("pt-BR")}
======================================================================

1. DIAGNÓSTICO DE INGESTÃO E PROCESSAMENTO DE DADOS (ETL / BACK-END)
----------------------------------------------------------------------
* Volume de transações tratadas: ${predResult.historical.reduce((sum, h) => sum + h.quantity, 0)} itens vendidos
* Amostra temporal histórica: ${numHistoricalDays} dias de operação monitorados
* Coerência de Regressão (R²): ${(predResult.r2 * 100).toFixed(2)}% (${predResult.r2Interpretation})
${predResult.confidenceWarning ? `* ⚠️ ALERTA: ${predResult.confidenceWarning}\n` : ""}
2. DEMONSTRATIVO DE RECONHECIMENTO DE KPIs ATUAIS (HISTÓRICO)
----------------------------------------------------------------------
* Faturamento Total Acumulado: ${formatCurrency(kpis.faturamentoTotal)}
* Ticket Médio por Transação: ${formatCurrency(kpis.ticketMedio)}
* Volume de Vendas Diárias (Quantidade Total): ${kpis.quantidadeVendas.toLocaleString("pt-BR")} unidades
* Produto Campeão de Comercialização: "${kpis.produtoMaisVendido}"

3. INTELIGÊNCIA PREDITIVA E DIREÇÃO ESTRATÉGICA (PRÓXIMOS ${numProjectedDays} DIAS)
----------------------------------------------------------------------
* Projeção Financeira Consolidada: ${formatCurrency(kpis.faturamentoProjetado30Dias)}
* Direção Analítica de Tendência: ${trendText}
* Índice médio projetado por dia: ${formatCurrency(totalProjetadoMedioPorDia)}
* Desempenho vs. Média Histórica: ${growthExpectation >= 0 ? "+" : ""}${growthExpectation.toFixed(2)}% de faturamento esperado

4. RECOMENDAÇÕES ANALÍTICAS EXECUTIVAS (SUGESTÃO FINANCEIRA)
----------------------------------------------------------------------
[${predResult.slope >= 0 ? "OPORTUNIDADE DE EXPANSÃO" : "ALERTA DE RETRAÇÃO"}]
${predResult.slope >= 0 
  ? `-> A tendência dos dados de vendas do seu produto principal "${kpis.produtoMaisVendido}" indica aceleração firme. Sugerimos elevar em até 15% os estoques reguladores e considerar otimização de preços para aumentar margens.` 
  : `-> Observamos tendência de enfraquecimento nas vendas médias diárias. Recomenda-se realizar campanhas rápidas com foco no produto "${kpis.produtoMaisVendido}" e revisar táticas de retenção para reverter a tendência de recessão antes do período de forecast final.`}

* Planeje sua equipe, reposição de insumos e fluxo de caixa contando com a projeção estruturada de ${formatCurrency(kpis.faturamentoProjetado30Dias)} para os próximos ${numProjectedDays} dias de mercado.

----------------------------------------------------------------------
Desenvolvido por Antecipa.io - Todos os direitos reservados.
` ;

  return { txtContent, filename };
}

/**
 * Default sample database mimicking a real small business sales pattern 
 * showing a moderate positive growth trend, some weekend dips and product names.
 * This is perfect for enabling a "one-click playground simulation".
 */
export function getSampleCSVData(): string {
  // We'll generate a highly realistic 45-day sales history CSV
  const products = ["Camisa Classic Fit", "Calça Chino Classic", "Jaqueta Corta-Vento", "Sapato Oxford Solado Couro", "Meias Performance Dry"];
  let csv = "Data,Produto,Quantidade,Valor_Total\n";

  const today = new Date();
  const msInDay = 24 * 60 * 60 * 1000;
  
  // Starting 45 days ago
  const startTimestamp = today.getTime() - 45 * msInDay;

  for (let i = 0; i < 45; i++) {
    const date = new Date(startTimestamp + i * msInDay);
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");
    const dateStr = `${yyyy}-${mm}-${dd}`;

    // Create a base growth trend with some noise
    const baseMultiplier = 1 + (i * 0.015); // Positive trend of 1.5% per day growth
    
    // Weekend pattern (Saturdays and Sundays have higher volume)
    const isWeekend = date.getDay() === 0 || date.getDay() === 6;
    const dayFactor = isWeekend ? 1.4 : 0.95;

    // Daily volume
    const dailyVolume = Math.round((8 + Math.random() * 6) * baseMultiplier * dayFactor);

    // Write individual transactions for this date
    // Randomize products
    const productDistribution = [
      { prod: products[0], share: 0.4, price: 89.90 },
      { prod: products[1], share: 0.25, price: 169.90 },
      { prod: products[2], share: 0.15, price: 249.90 },
      { prod: products[3], share: 0.10, price: 349.90 },
      { prod: products[4], share: 0.10, price: 29.90 }
    ];

    productDistribution.forEach((p, idx) => {
      const qty = Math.max(0, Math.round(dailyVolume * p.share + (Math.random() * 2 - 1)));
      if (qty > 0) {
        const totalValue = parseFloat((qty * p.price * (0.95 + Math.random() * 0.1)).toFixed(2));
        // Simple variations
        csv += `${dateStr},${p.prod},${qty},${totalValue}\n`;
      }
    });

    // Add some random duplicates to simulate duplicates removed
    if (i % 8 === 0) {
      csv += `${dateStr},${products[0]},2,179.80\n`;
      csv += `${dateStr},${products[0]},2,179.80\n`; // Exact duplicates
    }

    // Add some blank fields/nulls to test validation / nulls handled
    if (i % 12 === 0) {
      csv += `${dateStr},,3,269.70\n`; // Missing product name
      csv += `${dateStr},${products[1]},,169.90\n`; // Missing quantity
    }
  }

  return csv;
}
