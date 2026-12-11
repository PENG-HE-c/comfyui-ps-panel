/*
 * BatchWatermark.jsx
 * Adds a text or image watermark to all images in a folder.
 * Supports opacity, position, and scaling controls.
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

        var dlg = new Window("dialog", "Batch Watermark");

        var srcPanel = dlg.add("panel", undefined, "Source Images");
        srcPanel.orientation = "row";
        var srcField = srcPanel.add("edittext", undefined, "");
        srcField.characters = 35;
        var srcBtn = srcPanel.add("button", undefined, "Browse...");

        var outPanel = dlg.add("panel", undefined, "Output Folder");
        outPanel.orientation = "row";
        var outField = outPanel.add("edittext", undefined, "");
        outField.characters = 35;
        var outBtn = outPanel.add("button", undefined, "Browse...");

        var typePanel = dlg.add("panel", undefined, "Watermark Type");
        typePanel.orientation = "column";
        typePanel.alignChildren = ["left", "center"];
        var textRadio = typePanel.add("radiobutton", undefined, "Text watermark");
        var imageRadio = typePanel.add("radiobutton", undefined, "Image watermark (PNG)");
        textRadio.value = true;

        var textPanel = dlg.add("panel", undefined, "Text Settings");
        textPanel.orientation = "column";
        textPanel.alignChildren = ["left", "center"];
        var txtGrp = textPanel.add("group");
        txtGrp.add("statictext", undefined, "Text:");
        var watermarkText = txtGrp.add("edittext", undefined, "\u00A9 Your Name");
        watermarkText.characters = 30;
        var sizeGrp = textPanel.add("group");
        sizeGrp.add("statictext", undefined, "Size (% of image):");
        var sizeField = sizeGrp.add("edittext", undefined, "5");
        sizeField.characters = 6;

        var imgPanel = dlg.add("panel", undefined, "Image Watermark");
        imgPanel.orientation = "row";
        var imgField = imgPanel.add("edittext", undefined, "");
        imgField.characters = 35;
        var imgBtn = imgPanel.add("button", undefined, "Browse...");
        imgPanel.enabled = false;

        var posPanel = dlg.add("panel", undefined, "Position & Style");
        posPanel.orientation = "column";
        posPanel.alignChildren = ["left", "center"];
        var posGrp = posPanel.add("group");
        posGrp.add("statictext", undefined, "Position:");
        var posDropdown = posGrp.add("dropdownlist", undefined, [
            "Bottom Right", "Bottom Left", "Bottom Center",
            "Top Right", "Top Left", "Top Center", "Center"
        ]);
        posDropdown.selection = 0;
        var opGrp = posPanel.add("group");
        opGrp.add("statictext", undefined, "Opacity (%):");
        var opacityField = opGrp.add("edittext", undefined, "40");
        opacityField.characters = 5;
        var marginGrp = posPanel.add("group");
        marginGrp.add("statictext", undefined, "Margin (px):");
        var marginField = marginGrp.add("edittext", undefined, "20");
        marginField.characters = 5;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Apply", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };
        outBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) outField.text = f.fsName; };
        imgBtn.onClick = function () { var f = File.openDialog("Select watermark image", "*.png"); if (f) imgField.text = f.fsName; };

        textRadio.onClick = function () { textPanel.enabled = true; imgPanel.enabled = false; };
        imageRadio.onClick = function () { textPanel.enabled = false; imgPanel.enabled = true; };

        if (dlg.show() !== 1) return;

        var inputDir = new Folder(srcField.text);
        var outputDir = new Folder(outField.text);
        if (!inputDir.exists) { alert("Source folder not found."); return; }
        if (!outputDir.exists && !outputDir.create()) { alert("Could not create output folder:\n" + outputDir.fsName); return; }

        var useTextWatermark = textRadio.value;
        var wmText = watermarkText.text;
        var wmSizePercent = parseFloat(sizeField.text);
        var wmOpacity = parseFloat(opacityField.text);
        var wmMargin = parseInt(marginField.text, 10);
        var posIndex = posDropdown.selection.index;
        var wmImageFile = useTextWatermark ? null : new File(imgField.text);

        if (useTextWatermark && !wmText) { alert("Please enter watermark text."); return; }
        if (isNaN(wmSizePercent) || wmSizePercent <= 0) { alert("Please enter a valid size (% of image) greater than 0."); return; }
        if (isNaN(wmOpacity) || wmOpacity < 0 || wmOpacity > 100) { alert("Please enter a valid opacity between 0 and 100."); return; }
        if (isNaN(wmMargin) || wmMargin < 0) { alert("Please enter a valid margin (0 or greater)."); return; }
        if (!useTextWatermark && (!wmImageFile || !wmImageFile.exists)) { alert("Watermark image not found."); return; }

        var imgFiles = getImageFiles(inputDir);
        var processed = 0;
        var errors = 0;

        for (var i = 0; i < imgFiles.length; i++) {
            var doc = null;
            try {
                doc = app.open(imgFiles[i]);

                if (useTextWatermark) {
                    addTextWatermark(doc, wmText, wmSizePercent, wmOpacity, wmMargin, posIndex);
                } else {
                    addImageWatermark(doc, wmImageFile, wmOpacity, wmMargin, posIndex);
                }

                var savePath = uniqueFile(outputDir.fsName, doc.name.replace(/\.[^.]+$/, ""), "jpg");
                var jpgOpts = new JPEGSaveOptions();
                jpgOpts.quality = 10;
                jpgOpts.embedColorProfile = true;
                doc.flatten();
                doc.saveAs(savePath, jpgOpts, true);
                doc.close(SaveOptions.DONOTSAVECHANGES);
                doc = null;
                processed++;
            } catch (err) {
                errors++;
                try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
            }
        }

        alert("Watermark applied to " + processed + " images." +
              (errors > 0 ? "\n" + errors + " failed." : ""));

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.preferences.typeUnits = savedTypeUnits;
        app.displayDialogs = savedDialogMode;
    }

    function getImageFiles(folder) {
        var items = folder.getFiles();
        var result = [];
        var pattern = /\.(jpe?g|png|tiff?|psd|bmp)$/i;
        for (var k = 0; k < items.length; k++) {
            if (items[k] instanceof File && pattern.test(items[k].name)) result.push(items[k]);
        }
        return result;
    }

    function addTextWatermark(doc, text, sizePercent, opacity, margin, position) {
        var fontSize = Math.round(doc.height.as("px") * sizePercent / 100);
        if (fontSize < 10) fontSize = 10;

        var textLayer = doc.artLayers.add();
        textLayer.kind = LayerKind.TEXT;
        textLayer.name = "Watermark";
        textLayer.opacity = opacity;

        var textItem = textLayer.textItem;
        textItem.contents = text;
        textItem.size = UnitValue(fontSize, "px"); // fontSize is computed in pixels; "pt" would render ~4x too big at 300ppi
        try {
            textItem.font = "ArialMT";
        } catch (fontErr) {
            // Font not available; fall back to default font
        }
        textItem.color = makeColor(255, 255, 255);
        textItem.antiAliasMethod = AntiAlias.SMOOTH;

        var docW = doc.width.as("px");
        var docH = doc.height.as("px");

        // Place at a known origin first, then translate by measured bounds so the
        // layer is truly centered/anchored regardless of text justification.
        textItem.position = [UnitValue(0, "px"), UnitValue(fontSize, "px")];
        var coords = calculatePosition(textLayer, docW, docH, margin, position);
        var b = textLayer.bounds;
        var curCenterX = (b[0].as("px") + b[2].as("px")) / 2;
        var curCenterY = (b[1].as("px") + b[3].as("px")) / 2;
        textLayer.translate(UnitValue(coords[0] - curCenterX, "px"), UnitValue(coords[1] - curCenterY, "px"));
    }

    function addImageWatermark(doc, wmFile, opacity, margin, position) {
        var wmDoc = app.open(wmFile);
        wmDoc.selection.selectAll();
        // Copy Merged is unavailable on single-layer documents (a typical
        // flattened watermark file); plain Copy is the same composite there.
        try { wmDoc.selection.copy(true); } catch (eCm) { wmDoc.selection.copy(); }
        wmDoc.close(SaveOptions.DONOTSAVECHANGES);

        app.activeDocument = doc;
        doc.paste();
        var wmLayer = doc.activeLayer;
        wmLayer.name = "Watermark";
        wmLayer.opacity = opacity;

        var docW = doc.width.as("px");
        var docH = doc.height.as("px");
        var layerBounds = wmLayer.bounds;
        var layerW = layerBounds[2].as("px") - layerBounds[0].as("px");
        var layerH = layerBounds[3].as("px") - layerBounds[1].as("px");
        var maxW = docW * 0.25;
        var maxH = docH * 0.25;
        if (layerW > maxW || layerH > maxH) {
            var ratioW = maxW / layerW;
            var ratioH = maxH / layerH;
            var scaleFactor = Math.min(ratioW, ratioH) * 100;
            wmLayer.resize(scaleFactor, scaleFactor, AnchorPosition.MIDDLECENTER);
        }

        var coords = calculatePosition(wmLayer, docW, docH, margin, position);
        var currentX = (wmLayer.bounds[0].as("px") + wmLayer.bounds[2].as("px")) / 2;
        var currentY = (wmLayer.bounds[1].as("px") + wmLayer.bounds[3].as("px")) / 2;
        wmLayer.translate(UnitValue(coords[0] - currentX, "px"), UnitValue(coords[1] - currentY, "px"));
    }

    function calculatePosition(layer, docW, docH, margin, posIndex) {
        var b = layer.bounds;
        var lw = b[2].as("px") - b[0].as("px");
        var lh = b[3].as("px") - b[1].as("px");
        var x, y;

        // All returned coordinates are the layer CENTER (callers translate by center).
        switch (posIndex) {
            case 0: x = docW - lw / 2 - margin; y = docH - margin - lh / 2; break; // Bottom Right
            case 1: x = lw / 2 + margin; y = docH - margin - lh / 2; break; // Bottom Left
            case 2: x = docW / 2; y = docH - margin - lh / 2; break; // Bottom Center
            case 3: x = docW - lw / 2 - margin; y = margin + lh / 2; break; // Top Right
            case 4: x = lw / 2 + margin; y = margin + lh / 2; break; // Top Left
            case 5: x = docW / 2; y = margin + lh / 2; break; // Top Center
            case 6: x = docW / 2; y = docH / 2; break; // Center
            default: x = docW - lw / 2 - margin; y = docH - margin - lh / 2;
        }
        return [x, y];
    }

    function makeColor(r, g, b) {
        var c = new SolidColor();
        c.rgb.red = r;
        c.rgb.green = g;
        c.rgb.blue = b;
        return c;
    }

    function uniqueFile(dirPath, baseName, ext) {
        var f = new File(dirPath + "/" + baseName + "." + ext);
        var n = 1;
        while (f.exists) {
            f = new File(dirPath + "/" + baseName + "_" + n + "." + ext);
            n++;
        }
        return f;
    }
})();
