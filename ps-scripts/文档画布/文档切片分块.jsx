/*
 * SplitDocumentIntoTiles.jsx
 * Splits a large document into a grid of smaller tile images.
 * Useful for printing large format or creating image maps.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var doc = app.activeDocument;

        var dlg = new Window("dialog", "Split Document into Tiles");

        var modePanel = dlg.add("panel", undefined, "Split Mode");
        var byCount = modePanel.add("radiobutton", undefined, "By number of tiles");
        var bySize = modePanel.add("radiobutton", undefined, "By tile size (px)");
        byCount.value = true;

        var countPanel = dlg.add("panel", undefined, "Tile Count");
        countPanel.orientation = "row";
        countPanel.add("statictext", undefined, "Columns:");
        var colField = countPanel.add("edittext", undefined, "3");
        colField.characters = 4;
        countPanel.add("statictext", undefined, "Rows:");
        var rowField = countPanel.add("edittext", undefined, "3");
        rowField.characters = 4;

        var sizePanel = dlg.add("panel", undefined, "Tile Size");
        sizePanel.orientation = "row";
        sizePanel.add("statictext", undefined, "Width:");
        var tileW = sizePanel.add("edittext", undefined, "500");
        tileW.characters = 6;
        sizePanel.add("statictext", undefined, "Height:");
        var tileH = sizePanel.add("edittext", undefined, "500");
        tileH.characters = 6;
        sizePanel.enabled = false;

        byCount.onClick = function () { countPanel.enabled = true; sizePanel.enabled = false; };
        bySize.onClick = function () { countPanel.enabled = false; sizePanel.enabled = true; };

        var overlapGrp = dlg.add("group");
        overlapGrp.add("statictext", undefined, "Overlap (px):");
        var overlapField = overlapGrp.add("edittext", undefined, "0");
        overlapField.characters = 6;

        var destPanel = dlg.add("panel", undefined, "Output");
        destPanel.orientation = "row";
        var destField = destPanel.add("edittext", undefined,
            (function () { try { return doc.path.fsName; } catch (eP) { return Folder.desktop.fsName; } })());
        destField.characters = 35;
        var destBtn = destPanel.add("button", undefined, "...");

        var fmtGrp = dlg.add("group");
        fmtGrp.add("statictext", undefined, "Format:");
        var fmtDrop = fmtGrp.add("dropdownlist", undefined, ["PNG", "JPEG", "TIFF"]);
        fmtDrop.selection = 1;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Split", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        destBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) destField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var outputDir = new Folder(destField.text);
        if (!outputDir.exists && !outputDir.create()) {
            alert("Could not create output folder:\n" + outputDir.fsName);
            return;
        }

        var docW = doc.width.as("px");
        var docH = doc.height.as("px");
        var overlap = parseInt(overlapField.text, 10);
        var format = fmtDrop.selection.text;

        if (isNaN(overlap) || overlap < 0) overlap = 0;

        var cols, rows, tilePxW, tilePxH, stepX, stepY;
        var byCountMode = byCount.value;

        if (byCountMode) {
            cols = parseInt(colField.text, 10);
            rows = parseInt(rowField.text, 10);
            if (isNaN(cols) || cols < 1 || isNaN(rows) || rows < 1) {
                alert("Enter valid column and row counts (>= 1).");
                return;
            }
            tilePxW = Math.ceil(docW / cols);
            tilePxH = Math.ceil(docH / rows);
            // Step by the tile size; overlap EXTENDS each tile so the last
            // row/column still reaches the edge (previously it was dropped).
            stepX = tilePxW;
            stepY = tilePxH;
        } else {
            tilePxW = parseInt(tileW.text, 10);
            tilePxH = parseInt(tileH.text, 10);
            if (isNaN(tilePxW) || tilePxW < 1 || isNaN(tilePxH) || tilePxH < 1) {
                alert("Enter a valid tile width and height (>= 1 px).");
                return;
            }
            if (overlap >= tilePxW || overlap >= tilePxH) {
                alert("Overlap must be smaller than the tile size.");
                return;
            }
            stepX = tilePxW - overlap;
            stepY = tilePxH - overlap;
            cols = Math.ceil(docW / stepX);
            rows = Math.ceil(docH / stepY);
        }

        var baseName = doc.name.replace(/\.[^.]+$/, "");
        var tileCount = 0;

        for (var r = 0; r < rows; r++) {
            for (var c = 0; c < cols; c++) {
                var x1 = c * stepX;
                var y1 = r * stepY;
                if (x1 >= docW || y1 >= docH) continue; // no pixels left here
                var x2 = Math.min(x1 + tilePxW + (byCountMode ? overlap : 0), docW);
                var y2 = Math.min(y1 + tilePxH + (byCountMode ? overlap : 0), docH);
                if (x2 <= x1 || y2 <= y1) continue; // degenerate tile

                var tileDoc = doc.duplicate(baseName + "_tile");
                try {
                    tileDoc.flatten();
                    tileDoc.crop([
                        UnitValue(x1, "px"), UnitValue(y1, "px"),
                        UnitValue(x2, "px"), UnitValue(y2, "px")
                    ]);
                    var tileName = baseName + "_r" + padNum(r + 1, 2) + "_c" + padNum(c + 1, 2);
                    saveTile(tileDoc, outputDir, tileName, format);
                    tileCount++;
                } finally {
                    tileDoc.close(SaveOptions.DONOTSAVECHANGES); // always close (no leak on error)
                }
            }
        }

        // In by-count mode the overlap EXTENDS each tile beyond the base size
        var reportW = tilePxW + (byCountMode ? overlap : 0);
        var reportH = tilePxH + (byCountMode ? overlap : 0);
        alert("Split into " + tileCount + " tiles (" + cols + " x " + rows + ").\n" +
              "Tile size: " + reportW + " x " + reportH + " px (edge tiles may be smaller)");

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function padNum(n, len) {
        var s = n.toString();
        while (s.length < len) s = "0" + s;
        return s;
    }

    function saveTile(doc, folder, name, format) {
        var outFile, opts;
        switch (format) {
            case "PNG":
                outFile = new File(folder.fsName + "/" + name + ".png");
                opts = new PNGSaveOptions();
                break;
            case "JPEG":
                outFile = new File(folder.fsName + "/" + name + ".jpg");
                opts = new JPEGSaveOptions();
                opts.quality = 10;
                break;
            case "TIFF":
                outFile = new File(folder.fsName + "/" + name + ".tif");
                opts = new TiffSaveOptions();
                opts.imageCompression = TIFFEncoding.TIFFLZW;
                break;
        }
        doc.saveAs(outFile, opts, true);
    }
})();
