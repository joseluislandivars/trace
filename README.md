# Trace

Delineate non-overlapping research plot and crop row boundaries from a local UAV RGB orthomosaic (with an optional Canopy Height Model). All processing runs locally in your browser — files never leave your computer.

Part of the **Field tools** suite (**Nadir**, **FieldYield**, **Parcel**, **Plot**, **Trace**) with full **English**, **Spanish**, and **Portuguese** support.

## Features

- **Plots (with alleys)**: Detects distinct rectangular plots separated by bare soil/alley spacing on all sides, preserving irregular row and column gaps (alfalfa, cotton, corn, rice, breeding trials).
- **Rows (spaced strips)**: Detects non-overlapping parallel crop row strips separated by inter-row spacing.
- **Mosaic-first + optional CHM**: Uses ExG adaptive Otsu thresholding directly on the RGB orthomosaic. Add an optional CHM (even with a different origin or GSD) to suppress flat alley weeds and tighten separation.
- **Georeferencing-safe**: Computes orientation and spacing in pixel space first, then maps polygons back to your mosaic's embedded CRS. If two flight dates don't line up, run **Parcel** on each mosaic to align their boundaries.
- **Flexible FID numbering**: Pick where **FID 1** starts (`Top-Left`, `Top-Right`, `Bottom-Left`, `Bottom-Right`) and choose **Standard** or **Serpentine** ordering. Click any polygon on the map to inspect or delete it; FIDs renumber automatically.
- **Field-book CSV join**: Optionally upload a CSV containing `fid` plus any extra columns (`name`, `genotype`, `variety`, `treatment`, etc.). `fid = 1` in your CSV matches wherever you set **FID 1** to start on the boundaries. A sample template is included in `public/sample/fieldbook_sample.csv`.
- **Exports**:
  - **GeoJSON** (`EPSG:4326` / `CRS84` by default, or **Projected UTM**)
  - **Shapefile ZIP** (`.shp`, `.shx`, `.dbf`, `.prj`, `.cpg`)
  - **Field-book CSV** pre-populated with `fid`, `row`, `col`, and any matched columns

## Run locally

Extract the ZIP first.

- **Windows**: Double-click `Start.cmd`.
- **macOS**: Right-click the extracted folder in Finder, choose **Open in Terminal**, and run:

```bash
bash start.sh
```

The first launch requires internet to install Node packages (and portable Node.js 24 if not already installed). Keep the terminal window open and press `Ctrl+C` to stop.
