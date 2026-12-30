# Trace

Trace draws rectangular plot boundaries or parallel crop rows from a drone RGB orthomosaic. Mark the trial once, review the numbered outlines, then take the boundaries into [Parcel](https://github.com/joseluislandivars/parcel) or [Plot](https://github.com/joseluislandivars/plot). The interface supports English, Spanish and Portuguese.

[Watch the 44-second walkthrough](https://joseluislandivars.github.io/field-tools/#watch-trace) · [Explore Field Tools](https://joseluislandivars.github.io/field-tools/)

![Trace outlining 80 numbered plots in yellow inside the blue dashed trial area, with border rows excluded.](docs/images/trace-plots.jpg)

*Athalassa, Cyprus. Trace overlays on cropped and rotated [PHENOWEX imagery](https://doi.org/10.5281/zenodo.23529043) by Sajjad et al. (2026), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).*

## Map detail

Pause after zooming in to see a sharper window on compatible 8-bit RGB GeoTIFFs. The app uses the available processor and memory hints to limit the window to 1,280–2,304 pixels per side. It reads only the needed region, using a suitable overview when available. If the source blocks are too large, the overview stays visible. Zoom in further or use a tiled GeoTIFF with overviews for very large mosaics. The detail layer is for viewing only and pauses during processing.

## Run locally

[Download Trace for macOS or Windows](https://github.com/joseluislandivars/trace/releases/download/v1.2.0/trace-1.2.0.zip) and extract the ZIP. The first launch needs internet to set up Node.js 24 and its packages. Use a desktop or laptop for large files.

- On Windows, double-click `Start.cmd`.
- On macOS, open Terminal in the extracted folder and run `bash start.sh`.

Keep the terminal open. If the browser does not open, visit the local address printed in the terminal, usually `http://127.0.0.1:4722`. Press Ctrl+C to stop.

Trace reads files in your browser. The satellite basemap requests tiles from Esri for the visible area. To work without basemap requests, choose **Map style → None** before opening a file.

## Map a trial

1. Choose a north-up RGB GeoTIFF in a supported projected coordinate system in metres, such as WGS 84 UTM. Bands 1–3 must be red, green and blue. A georeferenced single-band canopy height model (CHM) in metres is optional.
2. Choose **Plots** for separate rectangles or **Rows** for parallel strips, including long row segments separated by cross-alleys. Right-drag or choose **Rotate map**. Drag up to turn the image clockwise and down to turn it counterclockwise. Hold Shift for finer control. Right-drag also works while selecting an area. Rotation changes the view only. Leave **Angle override** blank for automatic detection.
3. Click **Select area** and drag around the trial, leaving out border rows, weeds and neighbouring blocks. Leave a little bare ground around the outside plants. If the image already contains just the trial, you can skip this step.
4. Choose the starting corner and numbering order. **Serpentine** reverses direction on alternate rows. Click **Delineate**.
5. Check the plot count, alignment and numbering against the field plan. Select an outline to inspect or delete it. Shift-click to highlight a whole row, then choose **Delete selected** to remove all highlighted segments. Check planted border and guard rows against your field plan before numbering. Deletion renumbers the remaining plots and reapplies field-book matches. Redraw the area and run again if the trial includes extra strips.
6. Export GeoJSON or a shapefile ZIP for boundaries. **Advanced → Output CRS** defaults to **Mosaic CRS** for both formats. Choose **EPSG:4326 (Lat/Lon)** for WGS 84 longitude and latitude in both formats. **Auto** uses WGS 84 for GeoJSON and keeps shapefiles in the mosaic’s coordinates. CSV exports attributes only. To align the same boundaries with later flights, use Parcel.

### Measure a plot before running

Choose the **ruler** below Rotate map. In **Distance**, click one end of a plot and move to the other end. Click to place the endpoint. Double-click or press Enter to finish, or right-click to finish and close the ruler. The next click starts a new measurement. Use × to clear the result. **Area** shows area and perimeter. **Point** shows decimal, degrees/minutes/seconds and UTM coordinates. A finished measurement can be saved separately as GeoJSON, KML or a shapefile ZIP.

For narrow or merged plots, measure the long and short sides of one representative plot, excluding alleys. Match the ruler units to the app’s metres or feet. Under **Advanced**, enter **Plot length** and **Plot width** together. In Rows mode measure one segment between alleys and the width of one planted strip. Leave both blank for automatic detection. Keep **Auto settings** on to estimate colour and height thresholds. Use the information icons for help with each option.

**Try a small example.** Open [mosaic.tif](public/sample/mosaic.tif) and optionally [height.tif](public/sample/height.tif) from the extracted folder. With default settings the simulated example gives 12 plots, or 3 strips in Rows mode. The [sample field book](public/sample/fieldbook_sample.csv) labels the first six plots.

**Field books.** Use a unique positive integer `fid` for each record. Trace joins by number, so confirm the starting corner and order before interpreting labels. It generates `fid`, `row` and `col` in traversal order and keeps other matched columns. Shapefiles shorten field names to 10 characters and text to 254 UTF-8 bytes. Use GeoJSON for longer attributes.

## How Trace finds boundaries

Trace works on a sampled grid up to 1,100 pixels on the long side of the search window, or 2,400 in Rows mode or with measured dimensions. It masks pixels outside the rotated selection, skips missing data and maps results back through the raster window. The preview and analysis can use different overview levels.

Trace uses up to four workers for large GeoTIFF reads, subject to CPU and memory estimates. Each worker samples the same pixel centers. Trace applies results in the original order and retries failed jobs locally. In Rows mode it scores local changes in projected vegetation density to reduce the influence of the field outline and broad blocks.

- **Vegetation.** Trace computes normalized excess green and applies Otsu thresholding with a sensitivity multiplier. In automatic mode it also uses the Canopeo colour tests from Plot. Lower multipliers admit more pixels. Manual mode uses the excess-green test without the extra colour gate.
- **Height.** Trace samples the CHM on the RGB grid. Automatic mode disables the height cutoff when the sampled 90th percentile is below 12 cm. Missing heights fall back to colour. Different resolutions can be used if the imagery is aligned.
- **Layout.** Trace searches for the orientation that concentrates vegetation in perpendicular profiles, then identifies bands separated by gaps. It checks vegetation inside each candidate and compares plot cover with alley cover. Uniform sizing uses median dimensions limited by the closest spacing. Disable it for variable band widths. Edge trim moves each side inward.
- **Rows.** Trace looks for a regular spacing among at least eight parallel vegetation bands at several thresholds. This helps distinguish closely spaced rows even when the gaps are only a few pixels wide. When staggered rows obscure that pattern across the field, Trace also checks for regular bands within individual blocks. It uses these estimates only when at least three long blocks agree on spacing and more rows are supported. Review the warning and check alignment before exporting. Otherwise it uses the ordinary band search. It separates long segments at shared cross-alleys when the typical block length is at least four times the strip width. A break in a single row does not by itself split that row. Entering both dimensions uses the measured layout instead. These are local heuristics. Trace cannot identify which planted rows the field plan excludes.
- **Measured dimensions.** Trace tests both orientations of the two sides and scores bands by local contrast and agreement with the measured size. With uniform sizing, it uses the entered dimensions, limited by the closest spacing before trimming. When at least six bands have consistent spacing, Trace can recover faint internal divisions using the repeating pattern. Each cell still needs vegetation. With uniform sizing off, the measured dimensions guide detection and the observed bands set the sizes. These rules are local design choices. They replace the automatic minimum-area filter when both sides are supplied.
- **Sparse cover.** A message suggests waiting for another flight if estimated cover is below 3%, less than 2.5% survives the mask, or at least half of candidate rectangles have less than 12% cover. These are local screening rules. Shadows, crop colour, missing plants and height settings can also reduce the signal. The warning cannot establish crop age.

Trace estimates canopy-based outlines. It cannot infer the intended treatment layout or surveyed plot dimensions. Border plants may look identical to trial plants. Closed alleys, irregular planting, narrow or curving rows, and sparse emergence can lead to merged or missing boundaries. Check the map before using exported areas or assigning treatments.

## Sample checks

This development comparison uses one flight from the tuning dataset. It does not establish accuracy on other trials. Reference polygons were used for comparison only. Each prediction was paired with at most one reference by maximizing total intersection over union (IoU), the overlap area divided by the combined area.

| RGB input | Automatic result | Median IoU | Median centre separation |
| --- | --- | ---: | ---: |
| PHENOWEX, 13 March 2025, trial selected | 80 of 80 reference plots | 0.844 | 10 cm |

All listed pairs exceeded 0.50 IoU. The full Cyprus image also contained 16 planted border strips. Trace outlined 96 strips before selecting the trial.

For development use `npm ci`, `npm test`, `npm run lint` and `npm run build`. With the production server running, install Chromium with `npx playwright install chromium` and run `npm run test:sample`. Set `TRACE_URL` if the launcher chose another port.

## Credits

Developed by **Jose L. Landivar Scott**. Trace is a personal project and is not affiliated with or endorsed by Texas A&M AgriLife Research. [MIT license](LICENSE).

## Research and sources

### Papers and books

- Woebbecke, D. M., Meyer, G. E., Von Bargen, K., & Mortensen, D. A. (1995). [Color indices for weed identification under various soil, residue, and lighting conditions](https://doi.org/10.13031/2013.27838). *Transactions of the ASAE*, 38(1), 259–269.

  Trace uses the normalized 2g − r − b index to distinguish green vegetation from the background. The plot geometry and filtering rules are local to Trace.

- Otsu, N. (1979). [A threshold selection method from gray-level histograms](https://doi.org/10.1109/TSMC.1979.4310076). *IEEE Transactions on Systems, Man, and Cybernetics*, 9(1), 62–66.

  Trace maximizes between-class variance on the excess-green histogram of valid pixels. The 128 bins, floor and sensitivity adjustment are implementation choices.

- Patrignani, A., & Ochsner, T. E. (2015). [Canopeo: A powerful new tool for measuring fractional green canopy cover](https://doi.org/10.2134/agronj15.0150). *Agronomy Journal*, 107(6), 2312–2320.

  Trace adapts the RGB ratios and absolute excess-green test for its automatic mask. It shares Plot’s cutoffs of 0.95, 0.95 and 20 on an 8-bit scale. The paper evaluates canopy cover. Trace’s boundary detection and next-flight suggestion are separate local methods.

### Data and software

- Sajjad, N., Kamilaris, A., Pallides, A., & Padubidri, C. (2026). [UAV-LiDAR Dataset for High-Throughput Phenotyping of Triticale and Durum Wheat Genotypes in Athalassa, Cyprus (2024–2025)](https://doi.org/10.5281/zenodo.23529043). *Zenodo*, record 23529043. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

  The preview and video use cropped and rotated views of the March 13 orthomosaic with new Trace overlays. The 80 source polygons were converted to WGS 84 for comparison. An additional height test used the resampled surface minus terrain, with negative values clamped to zero and nodata preserved. The seedling example is simulated.

- Landivar Scott, J. L. (2026). [Plot](https://github.com/joseluislandivars/plot/tree/4b8cbcec31f2dad0bb4ecb93134697b83bb76d83). *GitHub*, v1.0.0, [MIT](https://github.com/joseluislandivars/plot/blob/4b8cbcec31f2dad0bb4ecb93134697b83bb76d83/LICENSE).

  Trace adapts Plot’s raster reading, colour classification and interface controls. The two bundled simulated TIFFs come from Plot’s 12-plot sample, unchanged.

- Landivar Scott, J. L. (2026). [Nadir](https://github.com/joseluislandivars/nadir/tree/65e84f9b418ac81b83544c1aaadc613078f9bf9f). *GitHub*, revision 65e84f9, [MIT](https://github.com/joseluislandivars/nadir/blob/65e84f9b418ac81b83544c1aaadc613078f9bf9f/LICENSE).

  Trace reuses Nadir’s measurement calculations, coordinate readouts and geometry exports. The ruler and its map interactions are adapted to work alongside trial selection.

- Turf Authors (2026). [Turf.js](https://github.com/Turfjs/turf/releases/tag/v7.5.1). *GitHub*, v7.5.1, MIT.

  The ruler uses [length](https://turfjs.org/docs/api/length) for distance and perimeter and [area](https://turfjs.org/docs/api/area) for geodesic area. Trace computes delineated plot sizes separately in the projected mosaic grid.

## How to cite

Jose L. Landivar Scott (2026). [Trace](https://github.com/joseluislandivars/trace/releases/tag/v1.2.0) (v1.2.0). Software. See [CITATION.cff](CITATION.cff).
