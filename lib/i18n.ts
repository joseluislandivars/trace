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
  "Export measurement": "Exportar medición",
  "Measure": "Medir",
  "Distance": "Distancia",
  "Point": "Punto",
  "Perimeter": "Perímetro",
  "segment": "tramo",
  "Clear measurement": "Borrar medición",
  "Rotate map": "Girar mapa",
  "Drag up to rotate clockwise or down to rotate counterclockwise. Hold Shift for finer control.": "Arrastra hacia arriba para girar en sentido horario o hacia abajo para girar al revés. Mantén pulsada Mayús para mayor precisión.",
  "Plot length": "Largo de parcela",
  "Plot width": "Ancho de parcela",
  "Measure the long side of one plot without the alley. Leave both sides blank for automatic detection.": "Mide el lado largo sin el callejón. Deja ambos campos vacíos para detectar automáticamente.",
  "Measure the short side without the alley. Trace checks both orientations and looks for gaps at this scale.": "Mide el lado corto sin el callejón. Trace prueba ambas orientaciones y busca separaciones a esta escala.",
  "Enter both sides or leave both blank. Length must be at least the width. Width must exceed twice the trim.": "Indica ambos lados o deja ambos vacíos. El largo debe ser al menos igual al ancho. El ancho debe superar el doble del recorte.",
  "Estimate vegetation sensitivity and minimum height from this flight. Entered plot dimensions still apply.": "Estima la sensibilidad y la altura mínima con este vuelo. Conserva las dimensiones indicadas.",
  "Use one size for all plots. With dimensions, use the entered sides, limited by the nearest plot spacing.": "Usa un tamaño común. Limita las dimensiones indicadas según la distancia entre parcelas vecinas.",
  "Lower values include more green pixels. Higher values exclude weak green signals. Range 0.4 to 2.": "Valores bajos incluyen más píxeles verdes. Los altos excluyen señales débiles. Rango de 0,4 a 2.",
  "Ignore plants below this height when a canopy height model is available. Zero disables the cutoff.": "Con un modelo de altura del dosel, omite plantas por debajo de esta altura. Usa cero para desactivar.",
  "Move every boundary inward by this distance on each side. Zero keeps the full outline.": "Recorta esta distancia en cada borde. Cero conserva el contorno completo.",
  "Clockwise angle from horizontal in the original image. Leave blank to detect it. Rotating the map only changes the view.": "Ángulo horario desde la horizontal de la imagen original. Déjalo vacío para detectarlo. Girar el mapa solo cambia la vista.",
  "Mosaic CRS keeps both exports in the mosaic coordinates. Auto uses longitude and latitude for GeoJSON only.": "El SRC del mosaico mantiene ambas exportaciones en las coordenadas del mosaico. Automático usa longitud y latitud solo para GeoJSON.",
  "Plots": "Parcelas",
  "Rows": "Surcos",
  "Mosaic CRS": "SRC del mosaico",
  "Match the CSV by fid. Choose where numbering starts below.": "El CSV se vincula por fid. Elige abajo dónde iniciar la numeración.",
  "Use Parcel to align boundaries across flights.": "Usa Parcel para alinear límites entre vuelos.",
  "Right-drag up or down to rotate. Select only the trial to exclude border rows.": "Arrastra hacia arriba o abajo con el botón derecho para girar. Selecciona solo el ensayo para excluir los surcos de borde.",
  "Green cover is sparse. If plants are still small, wait for the next flight before tracing boundaries.": "Hay poca cobertura verde. Si las plantas aún son pequeñas, espera al próximo vuelo para delimitar las parcelas.",
  "These look like narrow crop rows. Try Rows mode for better results.": "Parecen surcos de cultivo estrechos. Prueba el modo Surcos para obtener mejores resultados.",
  "Switch to Rows": "Cambiar a Surcos",
  "Check the plot count. Select only the trial. If plots merge, measure one and enter its length and width under Advanced.": "Revisa el número de parcelas. Selecciona solo el ensayo. Si las parcelas se unen, mide una e indica su largo y ancho en Avanzado.",
  "Check the spacing and plot count. Select just the trial and try again if boundaries are missing or merged.": "Revisa la separación y el número de parcelas. Si faltan límites o hay parcelas unidas, selecciona solo el ensayo y vuelve a intentarlo.",
  "Use a CSV with a unique positive integer fid for each plot.": "Usa un CSV con un fid entero positivo y único por parcela.",
  "Use a north-up RGB GeoTIFF with a projected coordinate system in metres.": "Usa un GeoTIFF RGB con el norte arriba y coordenadas proyectadas en metros.",
  "Select an area inside the mosaic.": "Selecciona un área dentro del mosaico.",
  "Use a georeferenced single-band CHM in metres.": "Usa un CHM georreferenciado de una banda en metros.",
  "No usable heights overlap this area. Check the CHM or remove it.": "No hay alturas válidas en esta área. Revisa el CHM o quítalo.",
  "The raster could not be read.": "No se pudo leer el ráster.",
  "Large files? Run locally": "¿Archivos grandes? Ejecuta la aplicación localmente",
  "Your browser uses this computer’s memory and processor. For large fields, use a desktop and close unused tabs.": "El navegador usa la memoria y el procesador de este equipo. Para campos grandes, usa una computadora de escritorio y cierra las pestañas que no necesites.",
  "Download ZIP": "Descargar ZIP",
  "Extract the ZIP. On macOS, open Terminal in the extracted folder and run bash start.sh. On Windows, double-click Start.cmd. Keep the terminal open and use the address it shows.": "Descomprime el ZIP. En macOS, abre Terminal en la carpeta extraída y ejecuta bash start.sh. En Windows, haz doble clic en Start.cmd. Mantén la terminal abierta y usa la dirección que muestra.",
  "Choose None under Map style to work without online basemaps.": "Elige Ninguno en Estilo del mapa para trabajar sin mapas base en línea.",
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
  "RGB orthomosaic": "Ortomosaico RGB",
  "GeoTIFF. RGB with red, green and blue as bands 1–3.": "GeoTIFF. RGB con rojo, verde y azul en las bandas 1–3.",
  "CHM (optional)": "CHM (opcional)",
  "GeoTIFF. Canopy height model in metres. Helps separate weeds or closed alleys.": "GeoTIFF. Modelo de altura del dosel en metros. Ayuda a separar malezas o callejones cerrados.",
  "Field book CSV (optional)": "Libro de campo CSV (opcional)",
  "FID 1 in the CSV matches wherever you set FID 1 to start on the boundaries. All extra columns (genotype, name, variety, etc.) are kept.": "El FID 1 del CSV coincide con donde elijas iniciar el FID 1 en los límites. Todas las columnas adicionales (genotipo, nombre, variedad, etc.) se conservan.",
  "Download sample CSV": "Descargar Plantilla CSV",
  "CSV template": "Plantilla CSV",
  "Layout": "Diseño",
  "Plots (with alleys)": "Parcelas (con callejones)",
  "Rows (spaced strips)": "Surcos (franjas espaciadas)",
  "Select just the trial. Shared alleys split rows into segments. Shift-click to select a whole row.": "Selecciona solo el ensayo. Los callejones comunes dividen los surcos en segmentos. Usa Mayús + clic para seleccionar un surco completo.",
  "{n} selected": "{n} seleccionados",
  "Settings": "Ajustes",
  "Advanced": "Avanzado",
  "Vegetation sensitivity": "Sensibilidad de vegetación",
  "Min height": "Altura mínima",
  "Edge trim": "Recorte de borde",
  "Min gap": "Espacio mínimo",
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
  "Stopped": "Detenido",
  "Running in browser": "Ejecutando en el navegador",
  "For large orthomosaics, download the ZIP and run Trace locally with Start.cmd or start.sh.": "Para ortomosaicos grandes, descarga el ZIP y ejecuta Trace en local con Start.cmd o start.sh.",
  "Previewing mosaic": "Vista previa del ortomosaico",
  "Select area": "Seleccionar área",
  "Redraw area": "Redibujar área",
  "Drag on mosaic…": "Arrastra sobre el mosaico…",
  "Clear area": "Limpiar área",
  "Auto settings": "Ajustes automáticos",
  "Uniform plot size": "Tamaño uniforme",
  "Hide": "Ocultar",
  "Show": "Mostrar",
};

const PT: Record<string, string> = {
  "Measure": "Medir",
  "Distance": "Distância",
  "Point": "Ponto",
  "Perimeter": "Perímetro",
  "segment": "segmento",
  "Export measurement": "Exportar medição",
  "Clear measurement": "Limpar medição",
  "Rotate map": "Girar mapa",
  "Drag up to rotate clockwise or down to rotate counterclockwise. Hold Shift for finer control.": "Arraste para cima para girar no sentido horário ou para baixo para girar no sentido anti-horário. Segure Shift para maior precisão.",
  "Plot length": "Comprimento da parcela",
  "Plot width": "Largura da parcela",
  "Measure the long side of one plot without the alley. Leave both sides blank for automatic detection.": "Meça o lado maior sem o corredor. Deixe os dois campos em branco para detecção automática.",
  "Measure the short side without the alley. Trace checks both orientations and looks for gaps at this scale.": "Meça o lado menor sem o corredor. O Trace testa as duas orientações e busca espaços nessa escala.",
  "Enter both sides or leave both blank. Length must be at least the width. Width must exceed twice the trim.": "Preencha os dois lados ou deixe ambos em branco. O comprimento deve ser pelo menos igual à largura. A largura deve superar o dobro do recuo.",
  "Estimate vegetation sensitivity and minimum height from this flight. Entered plot dimensions still apply.": "Estima a sensibilidade e a altura mínima com este voo. Mantém as dimensões informadas.",
  "Use one size for all plots. With dimensions, use the entered sides, limited by the nearest plot spacing.": "Usa um tamanho único. Limita as dimensões à distância entre parcelas vizinhas.",
  "Lower values include more green pixels. Higher values exclude weak green signals. Range 0.4 to 2.": "Valores baixos incluem mais pixels verdes. Valores altos excluem sinais fracos. Intervalo de 0,4 a 2.",
  "Ignore plants below this height when a canopy height model is available. Zero disables the cutoff.": "Com um modelo de altura do dossel, ignora plantas abaixo desta altura. Use zero para desativar.",
  "Move every boundary inward by this distance on each side. Zero keeps the full outline.": "Recua cada borda nessa distância. Zero mantém o contorno completo.",
  "Clockwise angle from horizontal in the original image. Leave blank to detect it. Rotating the map only changes the view.": "Ângulo horário a partir da horizontal da imagem original. Deixe em branco para detectar. Girar o mapa só muda a vista.",
  "Mosaic CRS keeps both exports in the mosaic coordinates. Auto uses longitude and latitude for GeoJSON only.": "O SRC do mosaico mantém as duas exportações nas coordenadas do mosaico. Automático usa longitude e latitude apenas para GeoJSON.",
  "Large files? Run locally": "Arquivos grandes? Execute localmente",
  "Your browser uses this computer’s memory and processor. For large fields, use a desktop and close unused tabs.": "O navegador usa a memória e o processador deste computador. Para campos grandes, use um computador de mesa e feche as abas que não estiver usando.",
  "Download ZIP": "Baixar ZIP",
  "Extract the ZIP. On macOS, open Terminal in the extracted folder and run bash start.sh. On Windows, double-click Start.cmd. Keep the terminal open and use the address it shows.": "Extraia o ZIP. No macOS, abra o Terminal na pasta extraída e execute bash start.sh. No Windows, clique duas vezes em Start.cmd. Mantenha o terminal aberto e use o endereço indicado.",
  "Choose None under Map style to work without online basemaps.": "Escolha Nenhum em Estilo do mapa para trabalhar sem mapas base on-line.",
  "Plots": "Parcelas",
  "Rows": "Linhas",
  "Mosaic CRS": "SRC do mosaico",
  "Match the CSV by fid. Choose where numbering starts below.": "O CSV é vinculado pelo fid. Escolha abaixo onde iniciar a numeração.",
  "Use Parcel to align boundaries across flights.": "Use o Parcel para alinhar limites entre voos.",
  "Right-drag up or down to rotate. Select only the trial to exclude border rows.": "Arraste para cima ou para baixo com o botão direito para girar. Selecione apenas o ensaio para excluir as linhas de bordadura.",
  "Green cover is sparse. If plants are still small, wait for the next flight before tracing boundaries.": "Há pouca cobertura verde. Se as plantas ainda estiverem pequenas, aguarde o próximo voo para delimitar as parcelas.",
  "These look like narrow crop rows. Try Rows mode for better results.": "Parecem linhas de cultivo estreitas. Experimente o modo Linhas para obter melhores resultados.",
  "Switch to Rows": "Mudar para Linhas",
  "Check the plot count. Select only the trial. If plots merge, measure one and enter its length and width under Advanced.": "Confira o número de parcelas. Selecione apenas o ensaio. Se as parcelas ficarem unidas, meça uma e insira o comprimento e a largura em Avançado.",
  "Check the spacing and plot count. Select just the trial and try again if boundaries are missing or merged.": "Confira o espaçamento e o número de parcelas. Se faltarem limites ou houver parcelas unidas, selecione apenas o ensaio e tente novamente.",
  "Use a CSV with a unique positive integer fid for each plot.": "Use um CSV com um fid inteiro positivo e exclusivo por parcela.",
  "Use a north-up RGB GeoTIFF with a projected coordinate system in metres.": "Use um GeoTIFF RGB com o norte para cima e coordenadas projetadas em metros.",
  "Select an area inside the mosaic.": "Selecione uma área dentro do mosaico.",
  "Use a georeferenced single-band CHM in metres.": "Use um CHM georreferenciado de uma banda em metros.",
  "No usable heights overlap this area. Check the CHM or remove it.": "Não há alturas válidas nesta área. Confira o CHM ou remova-o.",
  "The raster could not be read.": "Não foi possível ler o raster.",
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
  "RGB orthomosaic": "Ortomosaico RGB",
  "GeoTIFF. RGB with red, green and blue as bands 1–3.": "GeoTIFF. RGB com vermelho, verde e azul nas bandas 1–3.",
  "CHM (optional)": "CHM (opcional)",
  "GeoTIFF. Canopy height model in metres. Helps separate weeds or closed alleys.": "GeoTIFF. Modelo de altura do dossel em metros. Ajuda a separar plantas daninhas ou corredores fechados.",
  "Field book CSV (optional)": "Caderno de campo CSV (opcional)",
  "FID 1 in the CSV matches wherever you set FID 1 to start on the boundaries. All extra columns (genotype, name, variety, etc.) are kept.": "O FID 1 do CSV corresponde ao local onde você definir o início do FID 1 nos limites. Todas as colunas extras (genótipo, nome, variedade, etc.) são mantidas.",
  "Download sample CSV": "Baixar Modelo CSV",
  "CSV template": "Modelo CSV",
  "Layout": "Layout",
  "Plots (with alleys)": "Parcelas (com corredores)",
  "Rows (spaced strips)": "Linhas (faixas espaçadas)",
  "Select just the trial. Shared alleys split rows into segments. Shift-click to select a whole row.": "Selecione apenas o ensaio. Corredores comuns dividem as linhas em segmentos. Use Shift + clique para selecionar uma linha inteira.",
  "{n} selected": "{n} selecionados",
  "Settings": "Ajustes",
  "Advanced": "Avançado",
  "Vegetation sensitivity": "Sensibilidade da vegetação",
  "Min height": "Altura mínima",
  "Edge trim": "Corte de borda",
  "Min gap": "Espaço mínimo",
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
  "Stopped": "Parado",
  "Running in browser": "Executando no navegador",
  "For large orthomosaics, download the ZIP and run Trace locally with Start.cmd or start.sh.": "Para ortomosaicos grandes, baixe o ZIP e execute o Trace localmente com Start.cmd ou start.sh.",
  "Previewing mosaic": "Visualizando ortomosaico",
  "Select area": "Selecionar área",
  "Redraw area": "Redesenhar área",
  "Drag on mosaic…": "Arraste no mosaico…",
  "Clear area": "Limpar área",
  "Auto settings": "Ajustes automáticos",
  "Uniform plot size": "Tamanho uniforme",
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
