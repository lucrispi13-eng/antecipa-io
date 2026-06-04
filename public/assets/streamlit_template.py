import streamlit as st
import pandas as pd
import numpy as np
import datetime
from sklearn.linear_model import LinearRegression
import plotly.graph_objects as go

# 1. Configuração Inicial e Estilização de Marca 
st.set_page_config(
    page_title="Antecipa.io | Business Intelligence Preditivo",
    page_icon="📈",
    layout="wide",
    initial_sidebar_state="collapsed"
)

st.markdown("""
<style>
    .kpi-container {
        background-color: #0d1e36;
        border-radius: 10px;
        padding: 20px;
        border-left: 6px solid #f26419;
        box-shadow: 0 4px 6px -1px rgb(0,0,0,0.1);
        margin-bottom: 15px;
    }
    .kpi-title {
        font-size: 0.85rem;
        color: #94a3b8;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
    }
    .kpi-val {
        font-size: 1.85rem;
        font-weight: 700;
        color: #ffffff;
        margin-top: 5px;
    }
    .kpi-val-highlight {
        color: #f26419 !important;
    }
</style>
""", unsafe_allow_html=True)

# 2. Cabeçalho Principal
st.title("📈 Antecipa.io")
st.caption("O futuro das suas vendas com 30 dias de antecedência. Solução de BI Preditiva.")

# 3. Pilar 1: Ingestão de Dados
st.sidebar.header("Módulo de Ingestão")
uploaded_file = st.sidebar.file_uploader(
    "Insira seu histórico de vendas diárias (.CSV)", 
    type=["csv"],
    help="O arquivo deve conter: 'Data', 'Produto', 'Quantidade' e 'Valor_Total'"
)

if uploaded_file is None:
    st.info("💡 Carregue seu arquivo CSV na barra lateral. Dados simulados abaixo:")
    dates = pd.date_range(end=datetime.date.today(), periods=45)
    demo_df = pd.DataFrame({
        "Data": dates.strftime('%Y-%m-%d'),
        "Produto": np.random.choice(["Shirt", "Pants", "Jacket"], size=45),
        "Quantidade": np.random.randint(2, 12, size=45),
        "Valor_Total": np.random.uniform(100.0, 950.0, size=45)
    })
    demo_df["Valor_Total"] = demo_df["Valor_Total"] * (1 + (demo_df.index * 0.012))
    # Add weekend seasonality
    demo_df.loc[pd.to_datetime(demo_df['Data']).dt.dayofweek >= 5, "Valor_Total"] *= 1.4
    data_source_df = demo_df
    show_demo_warning = True
else:
    try:
        data_source_df = pd.read_csv(uploaded_file)
        show_demo_warning = False
    except Exception as e:
        st.error(f"Erro ao processar arquivo .CSV: {e}")
        st.stop()

# 4. Processamento
@st.cache_data
def process_and_clean_data(df):
    cleaned_df = df.copy()
    key_mapping = { "data": "Data", "produto": "Produto", "quantidade": "Quantidade", "valortotal": "Valor_Total" }
    rename_dict = { col: key_mapping[k] for col in cleaned_df.columns for k in key_mapping if k in col.lower().replace("_", "") }
    cleaned_df = cleaned_df.rename(columns=rename_dict)
    
    cleaned_df["Data"] = pd.to_datetime(cleaned_df["Data"], errors='coerce')
    cleaned_df = cleaned_df.dropna(subset=["Data"])
    cleaned_df["Quantidade"] = pd.to_numeric(cleaned_df["Quantidade"], errors='coerce').fillna(0).astype(int)
    cleaned_df["Valor_Total"] = pd.to_numeric(cleaned_df["Valor_Total"], errors='coerce').fillna(0.0)
    cleaned_df["Produto"] = cleaned_df["Produto"].fillna("Sem Identificação").astype(str)
    
    cleaned_df = cleaned_df.drop_duplicates()
    return cleaned_df

cleaned_data = process_and_clean_data(data_source_df)

# 5. Pilar 3: Inteligência Preditiva (Multivariate Linear Regression com IQR & Seasonality)
daily_sales = cleaned_data.groupby(cleaned_data["Data"].dt.date)["Valor_Total"].sum().reset_index()
daily_sales['Data'] = pd.to_datetime(daily_sales['Data'])
daily_sales = daily_sales.sort_values("Data").reset_index(drop=True)

# Outlier Detection (IQR)
Q1 = daily_sales["Valor_Total"].quantile(0.25)
Q3 = daily_sales["Valor_Total"].quantile(0.75)
IQR = Q3 - Q1
lower_bound = Q1 - 1.5 * IQR
upper_bound = Q3 + 1.5 * IQR

# Feature Engineering
daily_sales["Dias_Desde_Inicio"] = (daily_sales["Data"] - daily_sales["Data"].min()).dt.days
for i in range(1, 7):
    daily_sales[f"Weekday_{i}"] = (daily_sales["Data"].dt.dayofweek == i).astype(int)

valid_sales = daily_sales[(daily_sales["Valor_Total"] >= lower_bound) & (daily_sales["Valor_Total"] <= upper_bound)]

X_features = ["Dias_Desde_Inicio"] + [f"Weekday_{i}" for i in range(1, 7)]

if len(valid_sales) >= 2:
    X = valid_sales[X_features].values
    y = valid_sales["Valor_Total"].values
    
    model = LinearRegression()
    model.fit(X, y)
    
    last_day = daily_sales["Data"].max()
    future_dates = [last_day + datetime.timedelta(days=i) for i in range(1, 31)]
    future_indexes = np.array([daily_sales["Dias_Desde_Inicio"].max() + i for i in range(1, 31)])
    
    X_future = pd.DataFrame({"Dias_Desde_Inicio": future_indexes})
    X_future["Data"] = future_dates
    for i in range(1, 7):
        X_future[f"Weekday_{i}"] = (X_future["Data"].dt.dayofweek == i).astype(int)
        
    predictions = model.predict(X_future[X_features].values)
    predictions[predictions < 0] = 0.0 
    
    # R2 and standard error for confidence bands
    r2 = model.score(X, y)
    residuals = y - model.predict(X)
    std_error = np.std(residuals)
    
    proj_df = pd.DataFrame({
        "Data": future_dates,
        "Valor_Total": predictions,
        "Lower_Bound": np.maximum(0, predictions - std_error),
        "Upper_Bound": predictions + std_error,
        "Status": "Projetado"
    })
    
    daily_sales["Status"] = "Histórico"
    daily_sales["Lower_Bound"] = daily_sales["Valor_Total"]
    daily_sales["Upper_Bound"] = daily_sales["Valor_Total"]
    daily_sales_clean = daily_sales[["Data", "Valor_Total", "Lower_Bound", "Upper_Bound", "Status"]].copy()
    
    merged_chart_df = pd.concat([daily_sales_clean, proj_df], ignore_index=True)
    faturamento_projetado_sum = proj_df["Valor_Total"].sum()
    slope = model.coef_[0]
else:
    faturamento_projetado_sum = 0.0
    slope = 0.0
    merged_chart_df = pd.DataFrame(columns=["Data", "Valor_Total", "Status"])

faturamento_total_hist = cleaned_data["Valor_Total"].sum()
ticket_medio = cleaned_data["Valor_Total"].mean()

# 6. Pilar 4: Interface Visual (Dashboard)
if show_demo_warning:
    st.warning("⚠️ Exibindo dados simulados. Carregue seu próprio histórico .CSV.")

c1, c2, c3, c4 = st.columns(4)
with c1:
    st.markdown(f"<div class='kpi-container'><div class='kpi-title'>💰 Faturamento Histórico</div><div class='kpi-val'>R$ {faturamento_total_hist:,.2f}</div></div>", unsafe_allow_html=True)
with c2:
    st.markdown(f"<div class='kpi-container'><div class='kpi-title'>🛒 Ticket Médio</div><div class='kpi-val'>R$ {ticket_medio:,.2f}</div></div>", unsafe_allow_html=True)
with c4:
    st.markdown(f"<div class='kpi-container' style='border-left-color: #f26419;'><div class='kpi-title' style='color: #f8fafc'>🔮 Forecast 30 Dias</div><div class='kpi-val kpi-val-highlight'>R$ {faturamento_projetado_sum:,.2f}</div></div>", unsafe_allow_html=True)

st.subheader("📊 Gráfico de Performance Financeira & Projeção Avancada")
if not merged_chart_df.empty:
    fig = go.Figure()

    historico = merged_chart_df[merged_chart_df['Status'] == 'Histórico']
    projetado = merged_chart_df[merged_chart_df['Status'] == 'Projetado']

    fig.add_trace(go.Scatter(x=historico['Data'], y=historico['Valor_Total'], mode='lines+markers', name='Histórico Real', line=dict(color='#cbd5e1')))

    # Add Confidence Band
    fig.add_trace(go.Scatter(
        x=pd.concat([projetado['Data'], projetado['Data'][::-1]]),
        y=pd.concat([projetado['Upper_Bound'], projetado['Lower_Bound'][::-1]]),
        fill='toself',
        fillcolor='rgba(249, 115, 22, 0.2)',
        line=dict(color='rgba(255,255,255,0)'),
        hoverinfo="skip",
        showlegend=True,
        name='Banda de Confiança'
    ))

    fig.add_trace(go.Scatter(
        x=projetado['Data'], y=projetado['Valor_Total'], mode='lines', name='Projeção 30 Dias',
        line=dict(color='#f97316', width=3, dash='dash')
    ))

    fig.update_layout(xaxis_title="Data", yaxis_title="Faturamento (R$)", template="plotly_white")
    st.plotly_chart(fig, use_container_width=True)
else:
    st.info("Insira pelo menos 2 dias de histórico para ativar a regressão preditiva.")
