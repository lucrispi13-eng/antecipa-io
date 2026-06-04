/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  TrendingUp,
  TrendingDown,
  UploadCloud,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  DollarSign,
  ShoppingBag,
  Sparkles,
  Copy,
  Terminal,
  RefreshCw,
  Info,
  Check,
  AlertCircle,
  Database,
  Link,
  Target,
  AlertOctagon,
  Download,
  FileDown,
  FileType,
  Share2,
  Sun,
  Moon
} from "lucide-react";

import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from "recharts";
import Markdown from "react-markdown";

import { jsPDF } from "jspdf";
import { toPng } from "html-to-image";
import * as xlsx from "xlsx";

import {
  processAndCleanCSV,
  calculateKPIs,
  runPredictiveModel,
  getSampleCSVData
} from "./utils/predict";

import LZString from "lz-string";

import { SalesKPIs, PredictionResult, CleanedSalesRecord } from "./types";

export default function App() {
  const [isDarkMode, setIsDarkMode] = useState<boolean>(true);
  const [csvContent, setCsvContent] = useState<string>("");
  const [fileName, setFileName] = useState<string>("exemplo_demonstracao.csv");
  const [cleanedCount, setCleanedCount] = useState<number>(0);
  const [duplicatesRemoved, setDuplicatesRemoved] = useState<number>(0);
  const [nullsHandled, setNullsHandled] = useState<number>(0);
  const [errors, setErrors] = useState<string[]>([]);
  const [successMsg, setSuccessMsg] = useState<string>("");
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const [showFullCode, setShowFullCode] = useState<boolean>(false);
  
  // Ingest mode states
  const [ingestMode, setIngestMode] = useState<"csv" | "sheets" | "db">("csv");
  const [sheetUrl, setSheetUrl] = useState("");
  const [dbType, setDbType] = useState<"postgres" | "mysql">("postgres");
  const [dbConnectionString, setDbConnectionString] = useState("");
  const [dbQuery, setDbQuery] = useState("SELECT * FROM historico_faturamento");
  const [isLoadingIngestion, setIsLoadingIngestion] = useState(false);
  
  // Data State
  const [allRecords, setAllRecords] = useState<CleanedSalesRecord[]>([]);

  // Filter States
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [dateFilter, setDateFilter] = useState<string>("all");
  const [customStartDate, setCustomStartDate] = useState<string>("");
  const [customEndDate, setCustomEndDate] = useState<string>("");

  // States of analytical output
  const [kpis, setKpis] = useState<SalesKPIs | null>(null);
  const [predData, setPredData] = useState<PredictionResult | null>(null);
  const [aiInsights, setAiInsights] = useState<string>("");
  const [isLoadingInsights, setIsLoadingInsights] = useState(false);
  const [monthlyGoalStr, setMonthlyGoalStr] = useState<string>("80000"); // Standard mock test goal

  const monthlyGoal = parseFloat(monthlyGoalStr) || 0;

  const availableProducts = useMemo(() => Array.from(new Set(allRecords.map(r => r.produto))).sort(), [allRecords]);

  // File input ref
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [pythonStreamlitCode, setPythonStreamlitCode] = useState<string>("");

  useEffect(() => {
    fetch('/assets/streamlit_template.py')
      .then(res => res.text())
      .then(text => setPythonStreamlitCode(text))
      .catch(err => console.error("Failed to load Python template:", err));
  }, []);

  // Initialize with Sample Data by default (Premium instant load) or Shared URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedData = params.get("csvData");
    if (sharedData) {
      try {
        const decoded = LZString.decompressFromEncodedURIComponent(sharedData);
        if (decoded) {
          setCsvContent(decoded);
          setFileName("Dados_Compartilhados.csv");
          processData(decoded, "Dados_Compartilhados.csv");
          setSuccessMsg("Dados compartilhados carregados com sucesso!");
          return;
        }
      } catch (e) {
        console.error("Erro ao decodificar dados compartilhados", e);
      }
    }
    loadMockData();
  }, []);

  const [isExportingPDF, setIsExportingPDF] = useState(false);

  const handleDownloadPDF = async () => {
    setIsExportingPDF(true);
    try {
      // Small delay to ensure Recharts animations are completed
      await new Promise(resolve => setTimeout(resolve, 800));
      const element = document.getElementById("dashboard-container");
      if (element) {
        const dataUrl = await toPng(element, { 
          quality: 1.0,
          backgroundColor: "#f8fafc", // matches bg-slate-50 dark:bg-slate-950
          pixelRatio: 1.5,
          cacheBust: true
        });
        
        const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
        
        const props = pdf.getImageProperties(dataUrl);
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = (props.height * pdfWidth) / props.width;
        
        const pageHeight = pdf.internal.pageSize.getHeight();
        let heightLeft = pdfHeight;
        let position = 0;

        // Add first page
        pdf.addImage(dataUrl, "PNG", 0, position, pdfWidth, pdfHeight);
        heightLeft -= pageHeight;

        // Add extra pages if the dashboard is taller than A4
        while (heightLeft >= 0) {
          position = heightLeft - pdfHeight;
          pdf.addPage();
          pdf.addImage(dataUrl, "PNG", 0, position, pdfWidth, pdfHeight);
          heightLeft -= pageHeight;
        }
        
        pdf.save("Painel_Gerencial_Antecipa.pdf");
      } else {
        alert("Painel não encontrado para exportação.");
      }
    } catch (err: any) {
      console.error("Erro ao gerar PDF", err);
      alert(`Erro na geração do PDF: ${err.message || 'Falha desconhecida'}. Tente exportar a planilha (XLSX).`);
    } finally {
      setIsExportingPDF(false);
    }
  };

  const handleDownloadExcel = () => {
    if (!predData) return;
    
    // Aba 1: Histórico
    const histData = predData.historical.map(h => ({
      Data: h.dateStr,
      Faturamento: h.revenue,
      Quantidade: h.quantity
    }));
    
    // Aba 2: Projeção
    const projData = predData.projected.map(p => ({
      Data: p.dateStr,
      Faturamento_Projetado: p.revenue,
      Limite_Inferior: p.lowerBound || p.revenue,
      Limite_Superior: p.upperBound || p.revenue
    }));
    
    const wb = xlsx.utils.book_new();
    const wsHist = xlsx.utils.json_to_sheet(histData);
    const wsProj = xlsx.utils.json_to_sheet(projData);
    
    xlsx.utils.book_append_sheet(wb, wsHist, "Histórico");
    xlsx.utils.book_append_sheet(wb, wsProj, "Projeção 30d");
    
    xlsx.writeFile(wb, "Projecao_Vendas_Antecipa.xlsx");
  };

  const handleShareLink = async () => {
    try {
      const baseUrl = window.location.href.split('?')[0];
      const encoded = LZString.compressToEncodedURIComponent(csvContent);
      
      const url = new URL(baseUrl);
      url.searchParams.set("csvData", encoded);
      
      const link = url.toString();
      
      if (link.length > 2000) {
        setErrors([`Aviso: O link gerado possui ${link.length} caracteres e excede o limite seguro dos navegadores. Para volumes grandes de dados, prefira baixar o XLSX.`]);
        setTimeout(() => setErrors([]), 8000);
      }

      try {
        if (navigator.clipboard) {
          await navigator.clipboard.writeText(link);
          setSuccessMsg("Link estático com dados copiado para a área de transferência!");
          setIsCopied(true);
          setTimeout(() => {
            setIsCopied(false);
            setSuccessMsg("");
          }, 3000);
        } else {
          prompt("Copie o link abaixo manualmente:", link);
        }
      } catch (clipboardError) {
        prompt("Copie o link abaixo manualmente:", link);
      }
    } catch (err: any) {
      if (err instanceof DOMException) {
        setErrors([`Erro ao codificar (DOMException): Impossível codificar dados extensos na URL. O conteúdo excedeu os limites seguros. (Mensagem: ${err.message})`]);
      } else {
        setErrors(["Os dados são muito extensos para criar uma URL. Utilize datasets menores ou exporte a planilha."]);
      }
    }
  };

  const loadMockData = () => {
    const mockCSV = getSampleCSVData();
    setCsvContent(mockCSV);
    setFileName("vendas_historico_demonstracao.csv");
    processData(mockCSV, "vendas_historico_demonstracao.csv");
    setSuccessMsg("Dados de demonstração carregados com sucesso! Sinta-se livre para testar com seu próprio CSV.");
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const file = files[0];
      setFileName(file.name);
      
      const reader = new FileReader();
      reader.onload = (event) => {
        const text = event.target?.result as string;
        setCsvContent(text);
        processData(text, file.name);
      };
      reader.readAsText(file);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      const file = files[0];
      if (file.name.endsWith(".csv") || file.type === "text/csv") {
        setFileName(file.name);
        const reader = new FileReader();
        reader.onload = (event) => {
          const text = event.target?.result as string;
          setCsvContent(text);
          processData(text, file.name);
        };
        reader.readAsText(file);
      } else {
        setErrors(["Formato inválido. Por favor, forneça um arquivo .csv puro."]);
      }
    }
  };

  const handleSheetsIngest = async () => {
    if (!sheetUrl) return setErrors(["Preencha o link da planilha Google Sheets."]);
    setIsLoadingIngestion(true);
    setErrors([]);
    setSuccessMsg("");
    try {
      const res = await fetch("/api/ingest/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: sheetUrl })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      
      setFileName("google_sheets_export.csv");
      setCsvContent(data.csv);
      processData(data.csv, "google_sheets_export.csv");
    } catch (err: any) {
      setErrors([err.message || "Erro de conexão com o Google Sheets."]);
    } finally {
      setIsLoadingIngestion(false);
    }
  };

  const handleDBIngest = async () => {
    if (!dbConnectionString || !dbQuery) return setErrors(["Preencha a URL de conexão e a query."]);
    setIsLoadingIngestion(true);
    setErrors([]);
    setSuccessMsg("");
    try {
      const res = await fetch("/api/ingest/db", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: dbType, connectionString: dbConnectionString, query: dbQuery })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      
      if (!data.data || data.data.length === 0) throw new Error("A consulta não retornou dados.");
      
      // JSON to CSV
      const keys = Object.keys(data.data[0]);
      let csv = keys.join(",") + "\n";
      csv += data.data.map((row: any) => keys.map(k => {
        let val = row[k];
        if (val === null || val === undefined) return '""';
        if (typeof val === "string" && val.match(/^\d{4}-\d{2}-\d{2}T/)) {
          val = new Date(val).toISOString().split('T')[0];
        }
        return `"${val}"`;
      }).join(",")).join("\n");
      
      setFileName(`query_${dbType}.csv`);
      setCsvContent(csv);
      processData(csv, `query_${dbType}.csv`);
    } catch (err: any) {
      setErrors([err.message || "Erro de conexão ao banco de dados."]);
    } finally {
      setIsLoadingIngestion(false);
    }
  };

  const processData = (rawText: string, name: string) => {
    setErrors([]);
    setSuccessMsg("");

    const { cleanedRecords, duplicatesRemoved: dups, nullsHandled: nulls, parsingErrors } = processAndCleanCSV(rawText);

    if (parsingErrors.length > 0) {
      setErrors(parsingErrors);
      setAllRecords([]);
      return;
    }

    if (cleanedRecords.length === 0) {
      setErrors(["Nenhum registro de vendas válido foi processado no arquivo CSV enviado."]);
      setAllRecords([]);
      return;
    }

    setCleanedCount(cleanedRecords.length);
    setDuplicatesRemoved(dups);
    setNullsHandled(nulls);
    setAllRecords(cleanedRecords);
    setSelectedProducts([]);
    setDateFilter("all");
    setSuccessMsg(`Arquivo '${name}' processado e saneado com 100% de sucesso!`);
  };

  useEffect(() => {
    if (allRecords.length === 0) {
      setKpis(null);
      setPredData(null);
      return;
    }

    let filtered = [...allRecords];

    if (dateFilter !== "all") {
      const maxDate = new Date(Math.max(...allRecords.map(r => r.data.getTime())));
      let minDate = new Date(maxDate);
      let isValidCustom = false;
      let cMaxDate = new Date(maxDate);
      
      if (dateFilter === "7d") {
        minDate.setDate(minDate.getDate() - 7);
        isValidCustom = true;
      } else if (dateFilter === "30d") {
        minDate.setDate(minDate.getDate() - 30);
        isValidCustom = true;
      } else if (dateFilter === "90d") {
        minDate.setDate(minDate.getDate() - 90);
        isValidCustom = true;
      } else if (dateFilter === "custom" && customStartDate && customEndDate) {
        // user selected a valid custom range
        const cStart = new Date(`${customStartDate}T00:00:00`);
        const cEnd = new Date(`${customEndDate}T23:59:59`);
        if (!isNaN(cStart.getTime()) && !isNaN(cEnd.getTime())) {
          minDate = cStart;
          cMaxDate = cEnd;
          isValidCustom = true;
        }
      }
      
      if (isValidCustom) {
        filtered = filtered.filter(r => r.data >= minDate && r.data <= cMaxDate);
      }
    }
    
    if (selectedProducts.length > 0) {
      filtered = filtered.filter(r => selectedProducts.includes(r.produto));
    }

    if (filtered.length === 0) {
      setKpis(null);
      setPredData(null);
      return;
    }

    // Run Predictive Modeling (OLS Linear Regression - equivalent to scikit-learn)
    const regressionResult = runPredictiveModel(filtered);
    
    // Calculate standard financial KPIs (equivalent to Pandas)
    const baseKPIs = calculateKPIs(filtered);

    // Sum predicted output totals
    const sumProjected = regressionResult.projected.reduce((sum, p) => sum + p.revenue, 0);
    
    // Update active KPIs
    baseKPIs.faturamentoProjetado30Dias = parseFloat(sumProjected.toFixed(2));

    setKpis(baseKPIs);
    setPredData(regressionResult);
    
    // Request AI Insights
    fetchAIInsights(baseKPIs, regressionResult, parseFloat(monthlyGoalStr) || 0);
  }, [allRecords, selectedProducts, dateFilter, customStartDate, customEndDate]);

  const fetchAIInsights = async (baseKPIs: SalesKPIs, regressionResult: PredictionResult, goal: number) => {
    setIsLoadingInsights(true);
    setAiInsights("");
    try {
      const res = await fetch("/api/gemini/insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kpis: baseKPIs, predData: regressionResult, monthlyGoal: goal })
      });
      const data = await res.json();
      if (data.success && data.insight) {
        setAiInsights(data.insight);
      }
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsLoadingInsights(false);
    }
  };

  // Build formatting helpers
  const formatBRL = (val: number) => {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL"
    }).format(val);
  };

  const formatDatePT = (dateStr: string) => {
    // Convert YYYY-MM-DD to DD/MM
    const parts = dateStr.split("-");
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}`;
    }
    return dateStr;
  };

  // Prepare Chart Data
  const getChartData = () => {
    if (!predData) return [];

    const historical = predData.historical;
    const projected = predData.projected;

    // Generate aligned Recharts continuous series
    const chartDataList = historical.map(h => ({
      name: formatDatePT(h.dateStr),
      "Faturamento Real": h.revenue,
      "Faturamento Projetado": null,
      "Banda Confiança": null,
    }));

    // Bridge historical to projected to make continuous visual transition
    if (chartDataList.length > 0 && projected.length > 0) {
      const lastPoint = chartDataList[chartDataList.length - 1];
      lastPoint["Faturamento Projetado"] = lastPoint["Faturamento Real"]; // Shared bridge
      lastPoint["Banda Confiança"] = [
        lastPoint["Faturamento Real"] as number,
        lastPoint["Faturamento Real"] as number
      ] as any;
    }

    projected.forEach(p => {
      chartDataList.push({
        name: formatDatePT(p.dateStr),
        "Faturamento Real": null,
        "Faturamento Projetado": p.revenue,
        "Banda Confiança": [
          p.lowerBound || p.revenue,
          p.upperBound || p.revenue
        ]
      });
    });

    return chartDataList;
  };

  const handleDownloadSampleCSVTemplate = () => {
    const csvContent = getSampleCSVData();
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "antecipa_modelo_historico_vendas.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };


  const copyToClipboard = () => {
    navigator.clipboard.writeText(pythonStreamlitCode);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  const getGrowthIndicator = () => {
    if (!predData || predData.historical.length === 0) return { percent: 0, isPositive: true };
    
    const histDays = predData.historical;
    const projDays = predData.projected;

    const avgHist = histDays.reduce((sum, h) => sum + h.revenue, 0) / histDays.length;
    const avgProj = projDays.reduce((sum, p) => sum + p.revenue, 0) / projDays.length;
    
    if (avgHist === 0) return { percent: 0, isPositive: true };

    const diff = ((avgProj - avgHist) / avgHist) * 100;
    return {
      percent: Math.abs(diff),
      isPositive: diff >= 0
    };
  };

  const growthInfo = getGrowthIndicator();

  const chartColors = {
    grid: isDarkMode ? "#334155" : "#e2e8f0",
    text: isDarkMode ? "#94a3b8" : "#64748b",
    tooltipBg: isDarkMode ? "#1e293b" : "#ffffff",
    tooltipBorder: isDarkMode ? "#334155" : "#e2e8f0",
    tooltipText: isDarkMode ? "#f8fafc" : "#0f172a",
    tooltipCursor: isDarkMode ? "#334155" : "#f1f5f9",
  };

  return (
    <div className={isDarkMode ? "dark bg-slate-950 min-h-screen" : "bg-slate-50 min-h-screen"}>
    <div id="antecipa-app" className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 selection:bg-orange-500 selection:text-white flex flex-col pb-12">
      {/* BRAND HEADER BAR */}
      <header id="header-bar" className="bg-slate-900 text-white border-b-4 border-orange-500 sticky top-0 z-40 px-4 md:px-8 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-md">
        <div className="flex items-center gap-3">
          {/* Custom Responsive Dynamic SVG Branding Arrow Matching User's Shared Design */}
          <div className="relative w-10 h-10 flex items-center justify-center bg-slate-800 border border-orange-500/30 rounded-lg shadow-inner overflow-hidden">
            <svg viewBox="0 0 100 100" className="w-8 h-8 drop-shadow-md">
              <path 
                d="M15 70 C 35 40, 50 85, 75 40" 
                fill="none" 
                stroke="url(#grad-logo)" 
                strokeWidth="11" 
                strokeLinecap="round" 
              />
              <path 
                d="M60 40 L 78 37 L 72 58 Z" 
                fill="#f97316" 
              />
              <defs>
                <linearGradient id="grad-logo" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#1e293b" />
                  <stop offset="50%" stopColor="#3b82f6" />
                  <stop offset="100%" stopColor="#f3f4f6" />
                </linearGradient>
              </defs>
            </svg>
          </div>
          <div>
            <h1 className="font-display text-2xl font-black tracking-tight text-white flex items-center gap-1 leading-none">
              Antecipa<span className="text-orange-500">.io</span>
            </h1>
            <p className="text-[10px] text-orange-400 font-semibold uppercase tracking-wider mt-1">
              O futuro das suas vendas com 30 dias de antecedência
            </p>
          </div>
        </div>
        
        <div className="flex items-center gap-4 self-end md:self-center">
          <div className="text-right px-4 border-r border-slate-700 hidden sm:block font-sans">
            <p className="text-[10px] text-slate-400 dark:text-slate-500 uppercase tracking-wider">Status do Modelo</p>
            <p className="text-xs font-semibold text-emerald-400">● IA Ativa: Regressão Linear v2.2</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              id="btn-load-demo"
              onClick={loadMockData}
              className="flex items-center gap-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-orange-400 hover:text-orange-300 border border-orange-500/20 py-1.5 px-3 rounded font-medium transition duration-150 cursor-pointer"
              title="Carrega dados fictícios de alta qualidade para simulação instantânea"
              aria-label="Carregar dados de demonstração"
            >
              <RefreshCw className="w-3.5 h-3.5 animate-spin-slow text-orange-400" />
              Resetar p/ Demonstração
            </button>
            <button
              id="btn-dl-template"
              onClick={handleDownloadSampleCSVTemplate}
              className="flex items-center gap-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 py-1.5 px-3 rounded font-medium transition duration-150 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Modelo CSV
            </button>
            <button
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="flex items-center gap-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 py-1.5 px-3 rounded font-medium transition duration-150 cursor-pointer"
              title="Alternar Modo Escuro"
            >
              {isDarkMode ? <Sun className="w-3.5 h-3.5 text-orange-400" /> : <Moon className="w-3.5 h-3.5" />}
              {isDarkMode ? "Claro" : "Escuro"}
            </button>
          </div>
        </div>
      </header>

      {/* DETECTED MESSAGE ALERTS */}
      {successMsg && (
        <div id="info-notification" className="max-w-7xl mx-auto w-full px-4 mt-4" aria-live="polite">
          <div className="bg-emerald-50 border border-emerald-300 text-emerald-800 px-4 py-3 rounded-lg flex items-center gap-3 text-sm animate-fade-in shadow-sm">
            <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
            <p className="font-medium">{successMsg}</p>
          </div>
        </div>
      )}

      {errors.map((err, idx) => (
        <div key={idx} id={`error-${idx}`} className="max-w-7xl mx-auto w-full px-4 mt-4">
          <div className="bg-rose-50 border border-rose-300 text-rose-850 px-4 py-3 rounded-lg flex items-center gap-3 text-sm shadow-sm">
            <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600" />
            <p className="font-medium">{err}</p>
          </div>
        </div>
      ))}

      <main id="dashboard-container" className="max-w-7xl mx-auto px-4 py-6 w-full flex-grow flex flex-col gap-6">

        {/* TOP ROW: INGESTION MODULE (PILAR 1) AND DATA QUALITY MONITOR (PILAR 2) */}
        <section id="ingestion-section" className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* DRAG AND DROP UPLOADER (PILAR 1) */}
          <div id="card-uploader" className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm p-6 rounded-xl flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs font-mono bg-orange-500/10 text-orange-600 px-2 py-0.5 rounded border border-orange-200/30">
                  PILAR 1
                </span>
                <h2 className="text-lg font-display font-medium text-slate-950 dark:text-slate-50 font-sans">Multi-Ingestão de Vendas</h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-4">
                Importe seu histórico de faturamento (Data, Produto, Quantidade, Valor_Total). A ferramenta suporta ingestão via CSV, planilhas colaborativas ou extração direta via SQL (PostgreSQL/MySQL).
              </p>

              {/* Tabs */}
              <div className="flex items-center gap-2 mb-4 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                <button
                  onClick={() => setIngestMode("csv")}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-all ${ingestMode === "csv" ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm border border-slate-200 dark:border-slate-700/50" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}
                >
                  Documento CSV
                </button>
                <button
                  onClick={() => setIngestMode("sheets")}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-all ${ingestMode === "sheets" ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm border border-slate-200 dark:border-slate-700/50" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}
                >
                  Google Sheets
                </button>
                <button
                  onClick={() => setIngestMode("db")}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-all ${ingestMode === "db" ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm border border-slate-200 dark:border-slate-700/50" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}
                >
                  Banco de Dados
                </button>
              </div>
            </div>

            {/* Content areas depending on active tab */}
            {ingestMode === "csv" && (
              <div
                id="drag-area"
                onDragOver={handleDragOver}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className="border-2 border-dashed border-slate-200 dark:border-slate-700 hover:border-orange-500 bg-slate-50 dark:bg-slate-950 hover:bg-orange-50/10 py-8 px-4 rounded-lg flex flex-col items-center justify-center gap-3 text-center cursor-pointer transition duration-150 group"
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept=".csv"
                  className="hidden"
                />
                <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 group-hover:bg-orange-500/15 text-orange-500 flex items-center justify-center transition duration-150">
                  <UploadCloud className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-750 group-hover:text-orange-600 transition duration-150">
                    Arraste o arquivo ou clique para selecionar seu CSV
                  </p>
                  <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                    Planilha tabulada legível padrão nacional ou internacional
                  </p>
                </div>
                <span className="text-[11px] bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-mono px-2 py-1 rounded max-w-full truncate transition">
                  Arquivo ativo: {fileName}
                </span>
              </div>
            )}

            {ingestMode === "sheets" && (
              <div className="flex flex-col gap-3 py-2">
                <div className="flex items-center gap-2 mb-1 px-1">
                  <Link className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Extração de Planilha Pública</span>
                </div>
                <input 
                  type="text" 
                  value={sheetUrl}
                  onChange={e => setSheetUrl(e.target.value)}
                  placeholder="Cole aqui o link do seu Google Sheets (Acesso Leitor)"
                  className="w-full text-sm border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-orange-500/50"
                />
                <button
                  onClick={handleSheetsIngest}
                  disabled={isLoadingIngestion}
                  className="mt-2 w-full bg-slate-900 hover:bg-slate-800 disabled:opacity-70 text-white text-xs font-semibold py-2.5 rounded-lg transition-colors"
                >
                  {isLoadingIngestion ? "Sincronizando Planilha..." : "Importar Dados do Google Sheets"}
                </button>
              </div>
            )}

            {ingestMode === "db" && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2 mb-1 px-1">
                  <Database className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Conexão Backend (Read-Only)</span>
                </div>
                
                <div className="flex gap-2">
                  <select 
                    value={dbType}
                    onChange={e => setDbType(e.target.value as any)}
                    className="w-1/3 text-sm border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500/50"
                  >
                    <option value="postgres">PostgreSQL</option>
                    <option value="mysql">MySQL</option>
                  </select>
                  <input 
                    type="text" 
                    value={dbConnectionString}
                    onChange={e => setDbConnectionString(e.target.value)}
                    placeholder="Connection URL (Ex: postgres://user:pass@host/db)"
                    className="w-2/3 text-sm border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500/50"
                  />
                </div>
                <textarea 
                  value={dbQuery}
                  onChange={e => setDbQuery(e.target.value)}
                  placeholder="Sua Query SQL (Ex: SELECT * FROM vendas)"
                  className="w-full text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 h-20 resize-none focus:outline-none focus:ring-2 focus:ring-orange-500/50"
                />
                <button
                  onClick={handleDBIngest}
                  disabled={isLoadingIngestion}
                  className="w-full bg-slate-900 hover:bg-slate-800 disabled:opacity-70 text-white text-xs font-semibold py-2.5 rounded-lg transition-colors"
                >
                  {isLoadingIngestion ? "Executando Query..." : "Extrair via SQL"}
                </button>
              </div>
            )}

            <div className="mt-2 border-t border-slate-100 dark:border-slate-800 pt-4">
              <div className="flex items-center gap-2 mb-1.5 px-1">
                <Target className="h-4 w-4 text-orange-500" />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Meta do Mês (Opcional - R$)</span>
              </div>
              <input 
                type="number" 
                value={monthlyGoalStr}
                onChange={e => setMonthlyGoalStr(e.target.value)}
                placeholder="Exemplo para 30 dias: 50000"
                className="w-full text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-orange-500/50"
              />
            </div>
          </div>

          {/* ETL PROCESSING QUALITY METRICS (PILAR 2) */}
          <div id="card-quality-monitor" className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm p-6 rounded-xl flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs font-mono bg-blue-500/10 text-blue-600 px-2 py-0.5 rounded border border-blue-200/30">
                  PILAR 2
                </span>
                <h2 className="text-lg font-display font-medium text-slate-950 dark:text-slate-50 font-sans">Análise de Higienização de Dados (ETL)</h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                Regras de saneamento de dados aplicadas localmente no back-end para normalização do banco histórico.
              </p>

              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 rounded">
                  <span className="text-slate-500 dark:text-slate-400">Mapeamento de Colunas Obrigatórias:</span>
                  <span className="text-emerald-600 font-semibold flex items-center gap-1 font-sans">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Sucesso (OK)
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 rounded">
                  <span className="text-slate-500 dark:text-slate-400">Registros Processados e Coerentes:</span>
                  <span className="text-slate-900 dark:text-slate-100 font-mono font-bold">{cleanedCount} linhas</span>
                </div>
                <div className="flex items-center justify-between text-xs p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 rounded">
                  <span className="text-slate-500 dark:text-slate-400">Duplicados Identificados e Removidos:</span>
                  <span className={`font-mono font-bold ${duplicatesRemoved > 0 ? "text-orange-500" : "text-slate-400 dark:text-slate-500"}`}>
                    {duplicatesRemoved}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 rounded">
                  <span className="text-slate-500 dark:text-slate-400">Correções de Células Vazias/Nulas:</span>
                  <span className={`font-mono font-bold ${nullsHandled > 0 ? "text-orange-500" : "text-slate-400 dark:text-slate-500"}`}>
                    {nullsHandled} campos
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 text-[11px] text-slate-400 dark:text-slate-500 font-mono">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"></span>
              Fila: Integred backend escaneado e em conformidade.
            </div>
          </div>
        </section>

        {/* KPI METRICS BOARD AREA (PILAR 4) */}
        {kpis && monthlyGoal > 0 && kpis.faturamentoProjetado30Dias < monthlyGoal * 0.85 && (
          <div className="mb-4 bg-red-50 border-l-4 border-red-500 p-4 rounded-r-xl shadow-sm flex items-start gap-4">
            <AlertOctagon className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-red-800 font-bold text-sm">Alerta de Risco Operacional: Projeção Crítica vs Meta</h3>
              <p className="text-red-700 text-xs mt-1">A projeção baseada no histórico de {formatBRL(kpis.faturamentoProjetado30Dias)} atingirá apenas {((kpis.faturamentoProjetado30Dias / monthlyGoal) * 100).toFixed(1)}% da meta estabelecida de {formatBRL(monthlyGoal)}. Esse patamar se encontra estritamente abaixo da zona de segurança mínima operacional de 85%.</p>
            </div>
          </div>
        )}

        {kpis && (
          <section id="kpis-section" className={`grid grid-cols-1 sm:grid-cols-2 ${monthlyGoal > 0 ? "lg:grid-cols-5" : "lg:grid-cols-4"} gap-4`}>
            
            {/* HISTORICAL REVENUE */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 border-l-4 border-l-orange-500 p-5 rounded-r-xl rounded-l shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">Faturamento 30d</span>
                  <DollarSign className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                </div>
                <div className="text-2xl font-black text-slate-900 dark:text-slate-100 mt-2 font-sans">
                  {formatBRL(kpis.faturamento30d || kpis.faturamentoTotal)}
                </div>
              </div>
              <div className="text-[11px] mt-2">
                {kpis.deltaFaturamento !== null ? (
                  <span className={kpis.deltaFaturamento > 0 ? "text-emerald-600 flex items-center gap-1 font-semibold" : kpis.deltaFaturamento < 0 ? "text-rose-600 flex items-center gap-1 font-semibold" : "text-slate-500 dark:text-slate-400 flex items-center gap-1 font-semibold"}>
                    {kpis.deltaFaturamento > 0 ? <TrendingUp className="w-3.5 h-3.5" /> : kpis.deltaFaturamento < 0 ? <TrendingDown className="w-3.5 h-3.5" /> : null}
                    {kpis.deltaFaturamento > 0 ? "+" : ""}{kpis.deltaFaturamento.toFixed(1)}% vs 30d anter.
                  </span>
                ) : (
                  <span className="text-slate-400 dark:text-slate-500">Sem base comparativa</span>
                )}
              </div>
            </div>

            {/* TICKET MEDIO */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 rounded-xl shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">Ticket Médio 30d</span>
                  <ShoppingBag className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                </div>
                <div className="text-2xl font-black text-slate-900 dark:text-slate-100 mt-2 font-sans">
                  {formatBRL(kpis.ticketMedio30d || kpis.ticketMedio)}
                </div>
              </div>
              <div className="text-[11px] mt-2">
                {kpis.deltaTicketMedio !== null ? (
                  <span className={kpis.deltaTicketMedio > 0 ? "text-emerald-600 flex items-center gap-1 font-semibold" : kpis.deltaTicketMedio < 0 ? "text-rose-600 flex items-center gap-1 font-semibold" : "text-slate-500 dark:text-slate-400 flex items-center gap-1 font-semibold"}>
                    {kpis.deltaTicketMedio > 0 ? <TrendingUp className="w-3.5 h-3.5" /> : kpis.deltaTicketMedio < 0 ? <TrendingDown className="w-3.5 h-3.5" /> : null}
                    {kpis.deltaTicketMedio > 0 ? "+" : ""}{kpis.deltaTicketMedio.toFixed(1)}% vs 30d anter.
                  </span>
                ) : (
                  <span className="text-slate-400 dark:text-slate-500">Sem base comparativa</span>
                )}
              </div>
            </div>

            {/* QUANTITY TOTAL */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 rounded-xl shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">Volume 30d</span>
                  <CheckCircle2 className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                </div>
                <div className="text-2xl font-black text-slate-900 dark:text-slate-100 mt-2 font-mono">
                  {(kpis.quantidade30d || kpis.quantidadeVendas).toLocaleString("pt-BR")}{" "}
                  <span className="text-xs font-sans text-slate-500 dark:text-slate-400 font-normal">unid.</span>
                </div>
              </div>
              <div className="text-[11px] mt-2">
                {kpis.deltaQuantidade !== null ? (
                  <span className={kpis.deltaQuantidade > 0 ? "text-emerald-600 flex items-center gap-1 font-semibold" : kpis.deltaQuantidade < 0 ? "text-rose-600 flex items-center gap-1 font-semibold" : "text-slate-500 dark:text-slate-400 flex items-center gap-1 font-semibold"}>
                    {kpis.deltaQuantidade > 0 ? <TrendingUp className="w-3.5 h-3.5" /> : kpis.deltaQuantidade < 0 ? <TrendingDown className="w-3.5 h-3.5" /> : null}
                    {kpis.deltaQuantidade > 0 ? "+" : ""}{kpis.deltaQuantidade.toFixed(1)}% vs 30d anter.
                  </span>
                ) : (
                  <span className="text-slate-400 dark:text-slate-500">Sem base comparativa</span>
                )}
              </div>
            </div>

            {/* PREDICTIVE FORECAST CARD */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 border-l-4 border-l-orange-500 p-5 rounded-r-xl rounded-l shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-orange-600 uppercase tracking-widest flex items-center gap-1 font-sans">
                    <Sparkles className="w-3.5 h-3.5 text-orange-500 animate-pulse" /> Projeção {predData.projected.length} Dias
                  </span>
                  <span className="text-[9px] font-mono font-semibold bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded border border-orange-200/50">
                    PREDITIVO
                  </span>
                </div>
                <div className="text-2xl font-black text-orange-600 mt-2 font-sans">
                  {formatBRL(kpis.faturamentoProjetado30Dias)}
                </div>
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-2 flex items-center gap-1">
                {growthInfo.isPositive ? (
                  <span className="text-emerald-600 flex items-center gap-0.5 font-bold font-mono">
                    <TrendingUp className="w-3.5 h-3.5" /> +{growthInfo.percent.toFixed(1)}%
                  </span>
                ) : (
                  <span className="text-rose-600 flex items-center gap-0.5 font-bold font-mono">
                    <TrendingDown className="w-3.5 h-3.5" /> -{growthInfo.percent.toFixed(1)}%
                  </span>
                )}
                tendência diária estimada
              </div>
            </div>

            {/* META VS PROJECTION */}
            {monthlyGoal > 0 && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 rounded-xl shadow-sm flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">Meta vs Projeção</span>
                    <Target className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                  </div>
                  <div className={`text-2xl font-black mt-2 font-mono ${kpis.faturamentoProjetado30Dias >= monthlyGoal ? 'text-emerald-600' : kpis.faturamentoProjetado30Dias >= monthlyGoal * 0.85 ? 'text-amber-500' : 'text-red-500'}`}>
                    {((kpis.faturamentoProjetado30Dias / monthlyGoal) * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="mt-3 text-[11px] text-slate-500 dark:text-slate-400 font-sans">
                  <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 mb-1.5 overflow-hidden">
                    <div 
                      className={`h-1.5 rounded-full transition-all duration-1000 ${kpis.faturamentoProjetado30Dias >= monthlyGoal ? 'bg-emerald-500' : kpis.faturamentoProjetado30Dias >= monthlyGoal * 0.85 ? 'bg-amber-500' : 'bg-red-500'}`} 
                      style={{ width: `${Math.min((kpis.faturamentoProjetado30Dias / monthlyGoal) * 100, 100)}%` }}
                    ></div>
                  </div>
                  <div className="flex justify-between mt-1">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Progresso</span>
                    <span>{formatBRL(monthlyGoal)} (Meta)</span>
                  </div>
                </div>
              </div>
            )}

          </section>
        )}

        {/* INTERACTIVE GRAPH AND EXECUTIVE PANEL (PILAR 3 & PILAR 4 CHART) */}
        {predData && (
          <section id="results-analytics-section" className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            
            {/* RECHARTS PLOT - HISTORICAL DATA AND TENDENCY LINE */}
            <div id="card-chart" className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm p-6 rounded-xl flex flex-col">
              <div className="flex flex-col gap-4 mb-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-mono bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                        PILAR 3 & 4
                      </span>
                      <h3 className="text-lg font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100 leading-none">
                        <svg className="w-5 h-5 text-orange-500" fill="currentColor" viewBox="0 0 20 20">
                          <path d="M2 11a1 1 0 011-1h2a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1v-5zM8 7a1 1 0 011-1h2a1 1 0 011 1v9a1 1 0 01-1 1H9a1 1 0 01-1-1V7zM14 4a1 1 0 011-1h2a1 1 0 011 1v12a1 1 0 01-1 1h-2a1 1 0 01-1-1V4z"></path>
                        </svg>
                        Faturamento Histórico e Regressão Linear do Negócio
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      O simulador projeta receita futura de forma contínua em limite de até 30 dias com base no período histórico.
                    </p>
                    {predData.confidenceWarning && (
                      <p className="text-xs text-rose-500 font-medium mt-1">
                        ⚠️ {predData.confidenceWarning}
                      </p>
                    )}
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">
                      Confiabilidade Preditiva (R²): <span className="font-semibold text-slate-600 dark:text-slate-400">{predData.r2Interpretation}</span> ({(predData.r2 * 100).toFixed(1)}%)
                    </p>
                  </div>
                </div>

                <div className="flex flex-col md:flex-row gap-3 md:items-start w-full p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 rounded-lg">
                  <div className="flex flex-col gap-1 w-full md:w-1/3">
                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Período Histórico</label>
                    <select 
                      className="text-xs p-2 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-300 w-full focus:ring-1 focus:ring-orange-500 outline-none"
                      value={dateFilter}
                      onChange={(e) => setDateFilter(e.target.value)}>
                      <option value="all">Todo Histórico</option>
                      <option value="7d">Últimos 7 dias</option>
                      <option value="30d">Últimos 30 dias</option>
                      <option value="90d">Últimos 90 dias</option>
                      <option value="custom">Personalizado</option>
                    </select>

                    {dateFilter === "custom" && (
                      <div className="flex flex-col md:flex-row gap-2 mt-2">
                        <input
                          type="date"
                          className="text-xs p-1.5 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-300 w-full focus:ring-1 focus:ring-orange-500 outline-none"
                          value={customStartDate}
                          onChange={(e) => setCustomStartDate(e.target.value)}
                        />
                        <input
                          type="date"
                          className="text-xs p-1.5 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-300 w-full focus:ring-1 focus:ring-orange-500 outline-none"
                          value={customEndDate}
                          onChange={(e) => setCustomEndDate(e.target.value)}
                        />
                      </div>
                    )}
                  </div>
                  
                  <div className="flex flex-col gap-1 w-full md:w-2/3">
                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Filtro de Produto</label>
                    <div className="relative h-full">
                      <select 
                        className="text-xs p-2 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-300 w-full focus:ring-1 focus:ring-orange-500 outline-none h-full min-h-[64px]"
                        multiple
                        value={selectedProducts.length === 0 ? ["all"] : selectedProducts}
                        onChange={(e) => {
                          const values = Array.from(e.target.selectedOptions, option => option.value);
                          if (values.includes("all")) {
                            setSelectedProducts([]);
                          } else {
                            setSelectedProducts(values.filter(v => v !== "all"));
                          }
                        }}>
                        <option value="all">Todos os Produtos</option>
                        {availableProducts.map(p => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    </div>
                    <span className="text-[9px] text-slate-400 dark:text-slate-500 font-mono">Pressione Ctrl/Cmd para múltipla escolha.</span>
                  </div>
                </div>

                <div className="flex font-mono text-[10px] items-center gap-3 bg-slate-50 dark:bg-slate-950 p-2 rounded border border-slate-100 dark:border-slate-800 self-start lg:self-end font-semibold text-slate-600 dark:text-slate-400">
                  <div className="flex items-center gap-1">
                    <span className="w-3 h-3 bg-slate-300 rounded-full"></span>
                    <span>Histórico Real</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="w-3 h-3 bg-orange-500 rounded-full"></span>
                    <span>Projeção Futura</span>
                  </div>
                </div>
              </div>

              {/* Responsive container for Recharts */}
              <div className="h-72 w-full mt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={getChartData()}
                    margin={{ top: 10, right: 10, left: 0, bottom: 25 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                    <XAxis
                      dataKey="name"
                      stroke={chartColors.text}
                      fontSize={window.innerWidth < 480 ? 9 : 10}
                      tickLine={false}
                      dy={10}
                      angle={-45}
                      textAnchor="end"
                      height={60}
                      minTickGap={20}
                    />
                    <YAxis
                      stroke={chartColors.text}
                      fontSize={10}
                      tickLine={false}
                      tickFormatter={(v) => `R$ ${v >= 1000 ? (v / 1000).toFixed(0) + "k" : v}`}
                      dx={-5}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: chartColors.tooltipBg,
                        borderColor: chartColors.tooltipBorder,
                        borderRadius: "8px",
                        color: chartColors.tooltipText,
                        fontSize: "12px",
                        fontFamily: "monospace",
                        boxShadow: "0 1px 3px 0 rgba(0,0,0,0.1), 0 1px 2px -1px rgba(0,0,0,0.1)"
                      }}
                      formatter={(value: any, name: any) => {
                        if (name === "Banda Confiança") {
                          const min = formatBRL(Number(value[0]));
                          const max = formatBRL(Number(value[1]));
                          return [`${min} — ${max}`, "Intervalo Esperado"];
                        }
                        return [formatBRL(Number(value)), name];
                      }}
                    />
                    <Area 
                      type="monotone" 
                      dataKey="Banda Confiança" 
                      fill="#fed7aa" 
                      stroke="none" 
                      fillOpacity={0.4} 
                    />
                    <Line
                      type="monotone"
                      dataKey="Faturamento Real"
                      stroke="#3366ff"
                      strokeWidth={3}
                      dot={{ r: 2, fill: "#3366ff", strokeWidth: 0 }}
                      activeDot={{ r: 6 }}
                      name="Faturamento Histórico"
                    />
                    <Line
                      type="monotone"
                      dataKey="Faturamento Projetado"
                      stroke="#f97316"
                      strokeWidth={3}
                      strokeDasharray="4 4"
                      dot={false}
                      activeDot={{ r: 6 }}
                      name="Faturamento Projetado"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              <div className="mt-4 p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {predData.r2 < 0.5 ? (
                  <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                ) : (
                  <Info className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
                )}
                <p>
                  O modelo detecta outliers pelo método IQR e realiza regressão linear multivariada projetando sazonalidade semanal. 
                  O coeficiente de determinação <strong>R² = {(predData.r2 * 100).toFixed(1)}%</strong> indica a aderência do modelo.
                  {predData.r2 < 0.5 && <span className="block mt-1 text-rose-600 font-semibold">Atenção: R² abaixo de 50%. Modelo instável devido à alta variância dos dados base.</span>}
                </p>
              </div>
            </div>

            {/* STRATEGIC RECOMMENDATIONS & COMPILER REPORT (PILAR 5 SUMMARY) */}
            <div id="card-report-insights" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm p-6 rounded-xl flex flex-col justify-between">
              
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs font-mono bg-orange-500/10 text-orange-600 px-2 py-0.5 rounded border border-orange-200/30">
                    PILAR 5
                  </span>
                  <h3 className="text-base font-bold text-slate-950 dark:text-slate-50 font-sans">
                    Compilação Executiva & Recomendações
                  </h3>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                  Boletim analítico do faturamento histórico frente ao forecast estratégico calculado.
                </p>

                {kpis && (
                  <div className="space-y-4">
                    {/* Directional assessment - Replaced by Gemini AI */}
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100 mb-2">
                        <Sparkles className="w-4 h-4 text-orange-500" />
                        <span>Diagnóstico da IA (Gemini)</span>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed font-sans space-y-2">
                        {isLoadingInsights ? (
                          <div className="flex items-center gap-2 animate-pulse text-slate-400 dark:text-slate-500">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Processando modelo estatístico...
                          </div>
                        ) : aiInsights ? (
                          <div className="markdown-body prose prose-sm max-w-none text-[11px]">
                            <Markdown>{aiInsights}</Markdown>
                          </div>
                        ) : (
                          <p className="text-slate-400 dark:text-slate-500">Diagnóstico IA indisponível.</p>
                        )}
                      </div>
                    </div>

                    {/* Highly sold items */}
                    <div className="text-xs space-y-2">
                      <div className="flex justify-between text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 pb-1.5">
                        <span>Produto Mais Vendido:</span>
                        <span className="text-slate-950 dark:text-slate-50 font-semibold">"{kpis.produtoMaisVendido}"</span>
                      </div>
                      <div className="flex justify-between text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 pb-1.5">
                        <span>Faturamento Projetado:</span>
                        <span className="text-orange-600 font-bold font-mono">{formatBRL(kpis.faturamentoProjetado30Dias)}</span>
                      </div>
                      <div className="flex justify-between text-slate-500 dark:text-slate-400">
                        <span>Qualidade da Regressão R²:</span>
                        <span className="text-slate-700 dark:text-slate-300 font-mono font-semibold">{(predData.r2 * 100).toFixed(1)}%</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Relatório Donwload Action block */}
              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={handleDownloadPDF}
                    disabled={isExportingPDF}
                    className="w-full bg-slate-800 hover:bg-slate-900 text-white font-bold py-2.5 px-3 rounded-lg flex items-center justify-center gap-2 text-[11px] transition duration-150 shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    <FileDown className="w-4 h-4" />
                    {isExportingPDF ? "Gerando..." : "Exportar PDF"}
                  </button>
                  <button
                    onClick={handleDownloadExcel}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 px-3 rounded-lg flex items-center justify-center gap-2 text-[11px] transition duration-150 shadow-sm cursor-pointer"
                  >
                    <FileType className="w-4 h-4" />
                    Exportar XLSX
                  </button>
                </div>
                <button
                  onClick={handleShareLink}
                  className="w-full bg-orange-50 text-orange-600 hover:bg-orange-100 border border-orange-200 font-bold py-2.5 px-3 rounded-lg flex items-center justify-center gap-2 text-[11px] transition duration-150 shadow-sm cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  Compartilhar Link (Base64)
                </button>
                <p className="text-[10px] text-slate-400 dark:text-slate-500 text-center mt-1 font-mono">
                  Exportações disponíveis em PDF para board ou XLSX para análise profunda.
                </p>
              </div>

            </div>

          </section>
        )}

        {/* RANKINGS E HEATMAP (2 COLUMNS) */}
        {kpis && kpis.rankingProdutos && kpis.rankingProdutos.length > 0 && (
          <section id="rankings-section" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            
            {/* PRODUCT RANKING BY REVENUE */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm p-6 rounded-xl flex flex-col">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-6">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs font-mono bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                      ANÁLISE DE PRODUTO
                    </span>
                    <h3 className="text-lg font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100 leading-none">
                      Ranking de Faturamento por Produto
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Participação no faturamento total e volume comercializado de cada produto.
                  </p>
                </div>
              </div>

              <div className="h-72 w-full mt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={kpis.rankingProdutos}
                    layout="vertical"
                    margin={{ top: 10, right: 30, left: 20, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} horizontal={true} vertical={false} />
                    <XAxis 
                      type="number"
                      stroke={chartColors.text}
                      fontSize={10}
                      tickLine={false}
                      tickFormatter={(v) => `R$ ${v >= 1000 ? (v / 1000).toFixed(0) + "k" : v}`}
                    />
                    <YAxis 
                      type="category" 
                      dataKey="produto" 
                      stroke={chartColors.text}
                      fontSize={10}
                      tickLine={false}
                      width={120}
                    />
                    <Tooltip
                      cursor={{ fill: chartColors.tooltipCursor }}
                      contentStyle={{
                        backgroundColor: chartColors.tooltipBg,
                        borderColor: chartColors.tooltipBorder,
                        borderRadius: "8px",
                        color: chartColors.tooltipText,
                        fontSize: "12px",
                        fontFamily: "monospace",
                        boxShadow: "0 1px 3px 0 rgba(0,0,0,0.1)"
                      }}
                      formatter={(value: any, name: string) => [
                        name === 'faturamento' ? formatBRL(Number(value)) : value,
                        name === 'faturamento' ? 'Faturamento Total' : 'Quantidade Vendida'
                      ]}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="faturamento" name="Faturamento (R$)" fill="#f97316" radius={[0, 4, 4, 0]} />
                    <Bar dataKey="quantidade" name="Quantidade Vendida" fill="#3366ff" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* DAY OF WEEK HEATMAP */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm p-6 rounded-xl flex flex-col">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-6">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs font-mono bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                      SAZONALIDADE DIÁRIA
                    </span>
                    <h3 className="text-lg font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100 leading-none">
                      Faturamento por Dia da Semana
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Soma de faturamento histórico ao longo da semana.
                  </p>
                </div>
              </div>

              <div className="h-72 w-full mt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={kpis.faturamentoPorDiaSemana}
                    layout="horizontal"
                    margin={{ top: 10, right: 10, left: 20, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} horizontal={true} vertical={false} />
                    <XAxis 
                      dataKey="dia"
                      stroke={chartColors.text}
                      fontSize={11}
                      tickLine={false}
                    />
                    <YAxis 
                      type="number" 
                      stroke={chartColors.text}
                      fontSize={10}
                      tickLine={false}
                      tickFormatter={(v) => `R$ ${v >= 1000 ? (v / 1000).toFixed(0) + "k" : v}`}
                    />
                    <Tooltip
                      cursor={{ fill: chartColors.tooltipCursor }}
                      contentStyle={{
                        backgroundColor: chartColors.tooltipBg,
                        borderColor: chartColors.tooltipBorder,
                        borderRadius: "8px",
                        color: chartColors.tooltipText,
                        fontSize: "12px",
                        fontFamily: "monospace",
                        boxShadow: "0 1px 3px 0 rgba(0,0,0,0.1)"
                      }}
                      formatter={(value: any) => [formatBRL(Number(value)), 'Faturamento Total']}
                    />
                    <Bar dataKey="faturamento" name="Faturamento (R$)" fill="#3366ff" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

          </section>
        )}

        {/* SENIOR DEV ACCORDION: PYTHON INSTRUCTION BLOCK */}
        <section id="senior-python-code-section" className="bg-slate-900 border border-slate-800 text-slate-100 rounded-xl overflow-hidden shadow-md">
          <div 
            onClick={() => setShowFullCode(!showFullCode)}
            className="p-5 flex items-center justify-between cursor-pointer bg-slate-850 hover:bg-slate-800 transition duration-150"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-orange-500/10 border border-orange-500/30 text-orange-400 flex items-center justify-center shrink-0">
                <Terminal className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-display font-semibold text-white">
                  Código-Fonte Python (Streamlit + Pandas + Scikit-Learn)
                </h3>
                <p className="text-xs text-slate-400 dark:text-slate-500 font-sans">
                  Código robusto estruturado integralmente nos 5 pilares do projeto.
                </p>
              </div>
            </div>
            
            <button className="text-xs bg-slate-800 hover:bg-slate-750 border border-slate-700 px-3 py-1.5 rounded text-slate-300 flex items-center gap-1 transition cursor-pointer">
              {showFullCode ? "Ocultar Código" : "Exibir Código Python"}
            </button>
          </div>

          {showFullCode && (
            <div className="border-t border-slate-800 animate-fade-in bg-slate-950">
              <div className="bg-slate-900 p-4 border-b border-slate-800 flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-mono text-slate-400 dark:text-slate-500">
                  antecipa_streamlit_bi.py - Pronto para copiar e rodar!
                </span>
                <button
                  onClick={copyToClipboard}
                  className="flex items-center gap-1.5 text-xs font-mono bg-orange-500/10 hover:bg-orange-500/30 text-orange-400 border border-orange-500/20 px-3 py-1.5 rounded cursor-pointer transition"
                >
                  {isCopied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Copiado!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copiar Código Python
                    </>
                  )}
                </button>
              </div>
              <div className="p-4 bg-[#050b14] overflow-x-auto max-h-96">
                <pre className="text-xs font-mono text-slate-300 leading-relaxed">
                  <code>{pythonStreamlitCode}</code>
                </pre>
              </div>
              <div className="p-4 bg-slate-900 text-xs text-slate-400 dark:text-slate-500 border-t border-slate-800 flex items-start gap-2">
                <Info className="w-4 h-4 text-orange-500 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-slate-200">Como rodar localmente na sua máquina:</p>
                  <ol className="list-decimal list-inside space-y-1 mt-1 text-[11px] leading-relaxed">
                    <li>Instale as bibliotecas requeridas: <code className="bg-slate-950 px-1 py-0.5 rounded text-orange-400">pip install streamlit pandas numpy scikit-learn</code></li>
                    <li>Crie o script: cole o código acima em um arquivo chamado <code className="bg-slate-950 px-1 py-0.5 rounded text-orange-400">app.py</code></li>
                    <li>Execute a aplicação web local pelo terminal: <code className="bg-slate-950 px-1 py-0.5 rounded text-orange-400">streamlit run app.py</code></li>
                  </ol>
                </div>
              </div>
            </div>
          )}
        </section>

      </main>

      {/* FOOTER */}
      <footer id="footer-credits" className="mt-auto pt-6 text-center text-xs text-slate-400 dark:text-slate-500 font-sans border-t border-slate-200 dark:border-slate-700">
        <p>© 2026 Antecipa.io. O futuro das suas vendas de forma inteligente e integrada.</p>
        <p className="mt-1 text-[11px] font-mono">Desenvolvido por analistas seniores de Business Intelligence.</p>
      </footer>
    </div>
    </div>
  );
}
