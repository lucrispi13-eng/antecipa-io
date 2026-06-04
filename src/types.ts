/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface SalesRecord {
  Data: string;         // Date of the sale
  Produto: string;      // Product name
  Quantidade: number;   // Quantity sold
  Valor_Total: number;  // Total revenue from the sale
}

export interface CleanedSalesRecord {
  data: Date;
  dataStr: string;
  produto: string;
  quantidade: number;
  valorTotal: number;
}

export interface GroupedDailyRevenue {
  dateStr: string;
  timestamp: number;
  rawDate: Date;
  revenue: number;
  quantity: number;
  isProjected: boolean;
  predictedRevenue?: number;
  lowerBound?: number;
  upperBound?: number;
}

export interface PredictionResult {
  historical: GroupedDailyRevenue[];
  projected: GroupedDailyRevenue[];
  slope: number;
  intercept: number;
  r2: number; // Coefficient of determination
  confidenceWarning?: string;
  r2Interpretation?: string;
}

export interface ProductRanking {
  produto: string;
  faturamento: number;
  quantidade: number;
}

export interface SalesKPIs {
  faturamentoTotal: number;
  ticketMedio: number;
  quantidadeVendas: number;
  produtoMaisVendido: string;
  faturamentoProjetado30Dias: number;
  rankingProdutos: ProductRanking[];
  
  // New KPIs
  faturamento30d: number;
  deltaFaturamento: number | null;
  ticketMedio30d: number;
  deltaTicketMedio: number | null;
  quantidade30d: number;
  deltaQuantidade: number | null;
  faturamentoPorDiaSemana: { dia: string; faturamento: number }[];
}
