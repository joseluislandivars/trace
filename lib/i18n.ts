export type Locale = "en" | "es" | "pt";

const KEY = "trace.locale";
let current: Locale = "en";
let loaded = false;
const listeners = new Set<() => void>();

function initialLocale(): Locale {
  if (typeof window === "undefined") return "en";
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved === "en" || saved === "es" || saved === "pt") return saved;
  } catch {
    // Ignore storage errors.
  }
  const nav = (window.navigator.language || "").toLowerCase();
  if (nav.startsWith("es")) return "es";
  if (nav.startsWith("pt")) return "pt";
  return "en";
}

export function getLocale(): Locale {
  if (!loaded && typeof window !== "undefined") {
    loaded = true;
    current = initialLocale();
  }
  return current;
}

export function setLocale(next: Locale) {
  current = next;
  loaded = true;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // Ignore storage errors.
    }
  }
  for (const listener of listeners) listener();
}

export function subscribeLocale(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const ES: Record<string, string> = {
  "Delineate non-overlapping research plot and crop row boundaries from a local orthomosaic and optional canopy height model. Files stay in this browser.":
    "Delimita límites no superpuestos de parcelas y surcos de investigación a partir de un ortomosaico local y un modelo de altura del dosel opcional. Los archivos permanecen en este navegador.",
  "Language": "Idioma",
  "Zoom in": "Acercar",
  "Zoom out": "Alejar",
  "Map style": "Estilo del mapa",
  "Satellite": "Satélite",
  "None": "Ninguno",
  "Files stay in this browser.": "Los archivos permanecen en este navegador.",
  "Units": "Unidades",
  "Choose": "Elegir",
  "Replace": "Cambiar",
  "Remove": "Quitar",
  "Clear": "Limpiar",
  "RGB Orthomosaic": "Ortomosaico RGB",
  "GeoTIFF. RGB with red, green and blue as bands 1–3.": "GeoTIFF. RGB con rojo, verde y azul en las bandas 1–3.",
  "CHM (optional)": "CHM (opcional)",
  "GeoTIFF. Canopy height model in metres. Helps separate weeds or closed alleys.": "GeoTIFF. Modelo de altura del dosel en metros. Ayuda a separar malezas o callejones cerrados.",
  "Field book CSV (optional)": "Libro de campo CSV (opcional)",
  "FID 1 in the CSV matches wherever you set FID 1 to start on the boundaries. All extra columns (genotype, name, variety, etc.) are kept.": "El FID 1 del CSV coincide con donde elijas iniciar el FID 1 en los límites. Todas las columnas adicionales (genotipo, nombre, variedad, etc.) se conservan.",
  "Download sample CSV": "Descargar CSV de ejemplo",
  "Sample CSV": "CSV de ejemplo",
  "Layout": "Diseño",
  "Plots (with alleys)": "Parcelas (con callejones)",
  "Rows (spaced strips)": "Surcos (franjas espaciadas)",
  "Distinct plots with bare spacing between them on all sides, such as alfalfa or research trials.": "Parcelas separadas con espacio libre en todos los lados, como alfalfa o ensayos.",
  "Non-overlapping parallel crop rows separated by inter-row spacing.": "Surcos paralelos no superpuestos separados por espacio entre hileras.",
  "Settings": "Ajustes",
  "Advanced": "Avanzado",
  "Vegetation sensitivity": "Sensibilidad de vegetación",
  "Min height": "Altura mínima",
  "Edge trim": "Recorte de borde",
  "Min gap": "Espacio mínimo",
  "Min area": "Área mínima",
  "Angle override (deg)": "Ángulo manual (grados)",
  "Auto": "Automático",
  "Numbering": "Numeración",
  "FID 1 starts at": "FID 1 inicia en",
  "Top-Left": "Superior izquierda",
  "Top-Right": "Superior derecha",
  "Bottom-Left": "Inferior izquierda",
  "Bottom-Right": "Inferior derecha",
  "Order": "Orden",
  "Standard": "Estándar",
  "Serpentine": "Serpentina",
  "Output CRS": "SRC de salida",
  "EPSG:4326 (Lat/Lon)": "EPSG:4326 (Lat/Lon)",
  "Projected UTM": "UTM proyectado",
  "Delineate": "Delimitar",
  "Delineating…": "Delimitando…",
  "Stop": "Detener",
  "Opening the mosaic": "Abriendo el ortomosaico",
  "Reading the canopy height model": "Leyendo el modelo de altura del dosel",
  "Detecting canopy and orientation": "Detectando dosel y orientación",
  "Separating plots": "Separando parcelas",
  "Separating rows": "Separando surcos",
  "Assigning FIDs": "Asignando FIDs",
  "No plots or rows were detected. Try adjusting the sensitivity or minimum gap.": "No se detectaron parcelas ni surcos. Ajusta la sensibilidad o el espacio mínimo.",
  "Choose an RGB orthomosaic first.": "Elige primero un ortomosaico RGB.",
  "The run failed.": "La ejecución falló.",
  "{n} features": "{n} elementos",
  "{n} plots": "{n} parcelas",
  "{n} rows": "{n} surcos",
  "{n} matched CSV rows": "{n} filas CSV emparejadas",
  "Selected": "Seleccionado",
  "Delete selected": "Eliminar seleccionado",
  "Show FID labels": "Mostrar etiquetas FID",
  "Export": "Exportar",
  "GeoJSON": "GeoJSON",
  "Shapefile ZIP": "Shapefile ZIP",
  "Field book CSV": "CSV de libro de campo",
  "Copy coordinates": "Copiar coordenadas",
  "Copied": "Copiado",
  "Row": "Fila",
  "Col": "Col",
  "Area": "Área",
  "Angle": "Ángulo",
  "Field": "Campo",
  "No file chosen": "Sin archivo",
  "Tip: If two flights do not align, run Parcel on each mosaic to align their boundaries.": "Consejo: Si dos vuelos no coinciden, usa Parcel en cada ortomosaico para alinear sus límites.",
  "Running locally": "Ejecutando en local",
  "Running in browser": "Ejecutando en el navegador",
  "For large orthomosaics, download the ZIP and run Trace locally with Start.cmd or start.sh.": "Para ortomosaicos grandes, descarga el ZIP y ejecuta Trace en local con Start.cmd o start.sh.",
  "Previewing mosaic": "Vista previa del ortomosaico",
  "Hide": "Ocultar",
  "Show": "Mostrar",
};

const PT: Record<string, string> = {
  "Delineate non-overlapping research plot and crop row boundaries from a local orthomosaic and optional canopy height model. Files stay in this browser.":
    "Delimite limites não sobrepostos de parcelas e linhas de cultivo a partir de um ortomosaico local e um modelo de altura do dossel opcional. Os arquivos permanecem neste navegador.",
  "Language": "Idioma",
  "Zoom in": "Aproximar",
  "Zoom out": "Afastar",
  "Map style": "Estilo do mapa",
  "Satellite": "Satélite",
  "None": "Nenhum",
  "Files stay in this browser.": "Os arquivos permanecem neste navegador.",
  "Units": "Unidades",
  "Choose": "Escolher",
  "Replace": "Trocar",
  "Remove": "Remover",
  "Clear": "Limpar",
  "RGB Orthomosaic": "Ortomosaico RGB",
  "GeoTIFF. RGB with red, green and blue as bands 1–3.": "GeoTIFF. RGB com vermelho, verde e azul nas bandas 1–3.",
  "CHM (optional)": "CHM (opcional)",
  "GeoTIFF. Canopy height model in metres. Helps separate weeds or closed alleys.": "GeoTIFF. Modelo de altura do dossel em metros. Ajuda a separar plantas daninhas ou corredores fechados.",
  "Field book CSV (optional)": "Caderno de campo CSV (opcional)",
  "FID 1 in the CSV matches wherever you set FID 1 to start on the boundaries. All extra columns (genotype, name, variety, etc.) are kept.": "O FID 1 do CSV corresponde ao local onde você definir o início do FID 1 nos limites. Todas as colunas extras (genótipo, nome, variedade, etc.) são mantidas.",
  "Download sample CSV": "Baixar CSV de exemplo",
  "Sample CSV": "CSV de exemplo",
  "Layout": "Layout",
  "Plots (with alleys)": "Parcelas (com corredores)",
  "Rows (spaced strips)": "Linhas (faixas espaçadas)",
  "Distinct plots with bare spacing between them on all sides, such as alfalfa or research trials.": "Parcelas separadas com espaçamento livre em todos os lados, como alfafa ou ensaios.",
  "Non-overlapping parallel crop rows separated by inter-row spacing.": "Linhas paralelas não sobrepostas separadas por espaçamento entre linhas.",
  "Settings": "Ajustes",
  "Advanced": "Avançado",
  "Vegetation sensitivity": "Sensibilidade da vegetação",
  "Min height": "Altura mínima",
  "Edge trim": "Corte de borda",
  "Min gap": "Espaço mínimo",
  "Min area": "Área mínima",
  "Angle override (deg)": "Ângulo manual (graus)",
  "Auto": "Automático",
  "Numbering": "Numeração",
  "FID 1 starts at": "FID 1 começa em",
  "Top-Left": "Superior esquerda",
  "Top-Right": "Superior direita",
  "Bottom-Left": "Inferior esquerda",
  "Bottom-Right": "Inferior direita",
  "Order": "Ordem",
  "Standard": "Padrão",
  "Serpentine": "Serpentina",
  "Output CRS": "SRC de saída",
  "EPSG:4326 (Lat/Lon)": "EPSG:4326 (Lat/Lon)",
  "Projected UTM": "UTM projetado",
  "Delineate": "Delimitar",
  "Delineating…": "Delimitando…",
  "Stop": "Parar",
  "Opening the mosaic": "Abrindo o ortomosaico",
  "Reading the canopy height model": "Lendo o modelo de altura do dossel",
  "Detecting canopy and orientation": "Detectando dossel e orientação",
  "Separating plots": "Separando parcelas",
  "Separating rows": "Separando linhas",
  "Assigning FIDs": "Atribuindo FIDs",
  "No plots or rows were detected. Try adjusting the sensitivity or minimum gap.": "Nenhuma parcela ou linha foi detectada. Ajuste a sensibilidade ou o espaço mínimo.",
  "Choose an RGB orthomosaic first.": "Escolha primeiro um ortomosaico RGB.",
  "The run failed.": "A execução falhou.",
  "{n} features": "{n} feições",
  "{n} plots": "{n} parcelas",
  "{n} rows": "{n} linhas",
  "{n} matched CSV rows": "{n} linhas CSV correspondentes",
  "Selected": "Selecionado",
  "Delete selected": "Excluir selecionado",
  "Show FID labels": "Mostrar rótulos FID",
  "Export": "Exportar",
  "GeoJSON": "GeoJSON",
  "Shapefile ZIP": "Shapefile ZIP",
  "Field book CSV": "CSV de caderno de campo",
  "Copy coordinates": "Copiar coordenadas",
  "Copied": "Copiado",
  "Row": "Linha",
  "Col": "Col",
  "Area": "Área",
  "Angle": "Ângulo",
  "Field": "Área",
  "No file chosen": "Nenhum arquivo",
  "Tip: If two flights do not align, run Parcel on each mosaic to align their boundaries.": "Dica: Se dois voos não se alinharem, use o Parcel em cada ortomosaico para alinhar os limites.",
  "Running locally": "Executando localmente",
  "Running in browser": "Executando no navegador",
  "For large orthomosaics, download the ZIP and run Trace locally with Start.cmd or start.sh.": "Para ortomosaicos grandes, baixe o ZIP e execute o Trace localmente com Start.cmd ou start.sh.",
  "Previewing mosaic": "Visualizando ortomosaico",
  "Hide": "Ocultar",
  "Show": "Mostrar",
};

export function translate(locale: Locale, text: string): string {
  if (locale === "es") return ES[text] ?? text;
  if (locale === "pt") return PT[text] ?? text;
  return text;
}

export function fill(locale: Locale, template: string, values: Record<string, string | number>): string {
  let out = translate(locale, template);
  for (const [k, v] of Object.entries(values)) {
    out = out.replaceAll(`{${k}}`, String(v));
  }
  return out;
}
