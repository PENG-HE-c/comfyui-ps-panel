/*
 * ContactSheetCreator.jsx
 * Creates a contact sheet (thumbnail grid) from images in a folder.
 * Includes filenames and configurable grid layout.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedTypeUnits = app.preferences.typeUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.preferences.typeUnits = TypeUnits.POINTS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Contact Sheet Creator");

        var srcPanel = dlg.add("panel", undefined, "Source Folder");
        srcPanel.orientation = "row";
        var srcField = srcPanel.add("edittext", undefined, "");
        srcField.characters = 35;
        var srcBtn = srcPanel.add("button", undefined, "Browse...");

        var pagePanel = dlg.add("panel", undefined, "Page Size");
        pagePanel.orientation = "row";
        pagePanel.add("statictext", undefined, "W:");
        var pageWField = pagePanel.add("edittext", undefined, "2400");
        pageWField.characters = 6;
        pagePanel.add("statictext", undefined, "H:");
        var pageHField = pagePanel.add("edittext", undefined, "3000");
        pageHField.characters = 6;
        pagePanel.add("statictext", undefined, "px");

        var gridPanel = dlg.add("panel", undefined, "Grid");
        gridPanel.orientation = "row";
        gridPanel.add("statictext", undefined, "Columns:");
        var colField = gridPanel.add("edittext", undefined, "4");
        colField.characters = 4;
        gridPanel.add("statictext", undefined, "Rows:");
        var rowField = gridPanel.add("edittext", undefined, "5");
        rowField.characters = 4;

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];
        var showNames = optPanel.add("checkbox", undefined, "Show filenames");
        showNames.value = true;
        var marginGrp = optPanel.add("group");
        marginGrp.add("statictext", undefined, "Margin (px):");
        var marginField = marginGrp.add("edittext", undefined, "20");
        marginField.characters = 6;

        var bgGrp = optPanel.add("group");
        bgGrp.add("statictext", undefined, "Background:");
        var bgDrop = bgGrp.add("dropdownlist", undefined, ["White", "Black", "Gray"]);
        bgDrop.selection = 0;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Create", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var sourceDir = new Folder(srcField.text);
        if (!sourceDir.exists) { alert("Source folder not found."); return; }

        var pageW = parseInt(pageWField.text, 10);
        var pageH = parseInt(pageHField.text, 10);
        var cols = parseInt(colField.text, 10);
        var rows = parseInt(rowField.text, 10);
        var margin = parseInt(marginField.text, 10);
        var showFileNames = showNames.value;
        var labelHeight = showFileNames ? 20 : 0;

        if (isNaN(pageW) || pageW < 1 || isNaN(pageH) || pageH < 1) { alert("Enter a valid page size."); return; }
        if (isNaN(cols) || cols < 1 || isNaN(rows) || rows < 1) { alert("Enter valid columns and rows (>= 1)."); return; }
        if (isNaN(margin) || margin < 0) margin = 0;

        var bgColor = new SolidColor();
        switch (bgDrop.selection.index) {
            case 0: bgColor.rgb.red = 255; bgColor.rgb.green = 255; bgColor.rgb.blue = 255; break;
            case 1: bgColor.rgb.red = 0; bgColor.rgb.green = 0; bgColor.rgb.blue = 0; break;
            case 2: bgColor.rgb.red = 200; bgColor.rgb.green = 200; bgColor.rgb.blue = 200; break;
        }

        var cellW = Math.floor((pageW - margin * (cols + 1)) / cols);
        var cellH = Math.floor((pageH - margin * (rows + 1)) / rows) - labelHeight;
        if (cellW < 1 || cellH < 1) {
            alert("Cells are too small. Reduce margin/columns/rows or increase the page size.");
            return;
        }

        var imageFiles = getImages(sourceDir);
        if (imageFiles.length === 0) { alert("No images found."); return; }

        var perPage = cols * rows;
        var totalPages = Math.ceil(imageFiles.length / perPage);
        var skippedImages = 0;

        for (var page = 0; page < totalPages; page++) {
            var contactDoc = app.documents.add(
                UnitValue(pageW, "px"), UnitValue(pageH, "px"),
                150, "ContactSheet_" + (page + 1), NewDocumentMode.RGB, DocumentFill.WHITE
            );

            contactDoc.selection.selectAll();
            contactDoc.selection.fill(bgColor);
            contactDoc.selection.deselect();

            var startIdx = page * perPage;
            var endIdx = Math.min(startIdx + perPage, imageFiles.length);

            for (var idx = startIdx; idx < endIdx; idx++) {
                var gridIdx = idx - startIdx;
                var col = gridIdx % cols;
                var row = Math.floor(gridIdx / cols);
                var xPos = margin + col * (cellW + margin);
                var yPos = margin + row * (cellH + margin + labelHeight);

                var imgDoc = null;
                try {
                    imgDoc = app.open(imageFiles[idx]);
                    imgDoc.flatten();

                    // The contact sheet is RGB; convert non-RGB sources (CMYK,
                    // grayscale, indexed, lab) so the copy/paste into the sheet
                    // succeeds and colors are not mismatched. Bitmap cannot be
                    // converted directly to RGB — hop through Grayscale first.
                    if (imgDoc.mode === DocumentMode.BITMAP) {
                        imgDoc.changeMode(ChangeMode.GRAYSCALE);
                    }
                    if (imgDoc.mode !== DocumentMode.RGB) {
                        imgDoc.changeMode(ChangeMode.RGB);
                    }

                    // Resize to fit cell
                    var ratioW = cellW / imgDoc.width.as("px");
                    var ratioH = cellH / imgDoc.height.as("px");
                    var ratio = Math.min(ratioW, ratioH);
                    var newW = Math.round(imgDoc.width.as("px") * ratio);
                    var newH = Math.round(imgDoc.height.as("px") * ratio);
                    imgDoc.resizeImage(UnitValue(newW, "px"), UnitValue(newH, "px"), 72, ResampleMethod.BICUBICAUTOMATIC);

                    imgDoc.selection.selectAll();
                    // Copy Merged is unavailable on single-layer documents (most
                    // opened photos); plain Copy is the same composite there.
                    try { imgDoc.selection.copy(true); } catch (eCm) { imgDoc.selection.copy(); }
                    imgDoc.close(SaveOptions.DONOTSAVECHANGES);
                    imgDoc = null;

                    app.activeDocument = contactDoc;
                    contactDoc.paste();
                    var thumbLayer = contactDoc.activeLayer;
                    thumbLayer.name = imageFiles[idx].name;

                    // Position thumbnail centered in cell
                    var offsetX = xPos + (cellW - newW) / 2 - thumbLayer.bounds[0].as("px");
                    var offsetY = yPos + (cellH - newH) / 2 - thumbLayer.bounds[1].as("px");
                    thumbLayer.translate(UnitValue(offsetX, "px"), UnitValue(offsetY, "px"));

                    // Add filename label
                    if (showFileNames) {
                        var labelLayer = contactDoc.artLayers.add();
                        labelLayer.kind = LayerKind.TEXT;
                        var ti = labelLayer.textItem;
                        var shortName = imageFiles[idx].name;
                        if (shortName.length > 20) shortName = shortName.substring(0, 17) + "...";
                        ti.contents = shortName;
                        ti.size = UnitValue(9, "pt");
                        // "ArialMT" may not be installed; fall back to the
                        // default font rather than aborting the whole page.
                        try { ti.font = "ArialMT"; } catch (eFont) {}
                        ti.color = bgDrop.selection.index === 1 ? makeSolidColor(255, 255, 255) : makeSolidColor(0, 0, 0);
                        ti.justification = Justification.CENTER;
                        ti.position = [UnitValue(xPos + cellW / 2, "px"), UnitValue(yPos + cellH + labelHeight, "px")];
                    }
                } catch (err) {
                    // Skip unreadable images, closing the source document if
                    // it was opened so it does not accumulate on failures.
                    skippedImages++;
                    try { if (imgDoc) imgDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
                }
            }

            contactDoc.flatten();

            // Save the page and close it (it was previously left open and never saved).
            var sheetFile = new File(sourceDir.fsName + "/ContactSheet_" + (page + 1) + ".jpg");
            var sheetOpts = new JPEGSaveOptions();
            sheetOpts.quality = 10;
            contactDoc.saveAs(sheetFile, sheetOpts, true);
            contactDoc.close(SaveOptions.DONOTSAVECHANGES);
        }

        alert("Created " + totalPages + " contact sheet(s) from " + imageFiles.length + " images." +
              (skippedImages > 0 ? "\nSkipped " + skippedImages + " unreadable image(s)." : "") +
              "\nSaved to: " + sourceDir.fsName);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.preferences.typeUnits = savedTypeUnits;
        app.displayDialogs = savedDialogMode;
    }

    function getImages(folder) {
        var items = folder.getFiles();
        var result = [];
        var pattern = /\.(jpe?g|png|tiff?|psd|bmp|gif)$/i;
        // Exclude this script's own output so re-running does not pick up the
        // previous run's contact sheets as source images.
        var ownOutput = /^ContactSheet_\d+\.jpg$/i;
        for (var i = 0; i < items.length; i++) {
            if (items[i] instanceof File && pattern.test(items[i].name) && !ownOutput.test(items[i].name)) result.push(items[i]);
        }
        result.sort(function (a, b) { return a.name < b.name ? -1 : 1; });
        return result;
    }

    function makeSolidColor(r, g, b) {
        var c = new SolidColor();
        c.rgb.red = r;
        c.rgb.green = g;
        c.rgb.blue = b;
        return c;
    }
})();
