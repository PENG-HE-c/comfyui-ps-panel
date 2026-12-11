/*
 * ExportWithBackgroundVariants.jsx
 * Exports the current document with different background colors.
 * Useful for logo/icon design where you need transparent, white, black, etc.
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

        var dlg = new Window("dialog", "Export with Background Variants");

        var destPanel = dlg.add("panel", undefined, "Output Folder");
        destPanel.orientation = "row";
        var destField = destPanel.add("edittext", undefined, (function () { try { return doc.path.fsName; } catch (e) { return Folder.desktop.fsName; } })());
        destField.characters = 35;
        var destBtn = destPanel.add("button", undefined, "...");

        var bgPanel = dlg.add("panel", undefined, "Background Variants");
        bgPanel.orientation = "column";
        bgPanel.alignChildren = ["left", "center"];
        var chkTransparent = bgPanel.add("checkbox", undefined, "Transparent (PNG)");
        chkTransparent.value = true;
        var chkWhite = bgPanel.add("checkbox", undefined, "White");
        chkWhite.value = true;
        var chkBlack = bgPanel.add("checkbox", undefined, "Black");
        chkBlack.value = true;
        var chkGray = bgPanel.add("checkbox", undefined, "Gray (#808080)");
        chkGray.value = false;
        var chkCustom = bgPanel.add("checkbox", undefined, "Custom color");
        chkCustom.value = false;

        var customGrp = bgPanel.add("group");
        customGrp.add("statictext", undefined, "R:");
        var rField = customGrp.add("edittext", undefined, "0");
        rField.characters = 4;
        customGrp.add("statictext", undefined, "G:");
        var gField = customGrp.add("edittext", undefined, "120");
        gField.characters = 4;
        customGrp.add("statictext", undefined, "B:");
        var bField = customGrp.add("edittext", undefined, "255");
        bField.characters = 4;

        var fmtPanel = dlg.add("panel", undefined, "Format for Solid Backgrounds");
        fmtPanel.orientation = "row";
        var fmtDrop = fmtPanel.add("dropdownlist", undefined, ["JPEG", "PNG"]);
        fmtDrop.selection = 0;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Export", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        destBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) destField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var outputDir = new Folder(destField.text);
        if (!outputDir.exists) outputDir.create();

        var baseName = doc.name.replace(/\.[^.]+$/, "");
        // Strip characters that are illegal in filenames so saveAs cannot fail
        // or produce an unexpected path.
        baseName = baseName.replace(/[\/\\:*?"<>|]/g, "_");
        if (baseName.length === 0) baseName = "export";
        var solidFormat = fmtDrop.selection.text;
        var exported = 0;

        var variants = [];
        if (chkTransparent.value) variants.push({ name: "transparent", color: null });
        if (chkWhite.value) variants.push({ name: "white", color: makeSolidColor(255, 255, 255) });
        if (chkBlack.value) variants.push({ name: "black", color: makeSolidColor(0, 0, 0) });
        if (chkGray.value) variants.push({ name: "gray", color: makeSolidColor(128, 128, 128) });
        if (chkCustom.value) {
            variants.push({
                name: "custom",
                color: makeSolidColor(parseInt(rField.text, 10), parseInt(gField.text, 10), parseInt(bField.text, 10))
            });
        }

        for (var i = 0; i < variants.length; i++) {
            var variant = variants[i];
            var tempDoc = doc.duplicate(baseName + "_" + variant.name);

            if (variant.color) {
                // If the bottom layer is a locked Background, a new layer cannot
                // be moved beneath it, so the opaque fill would sit ON TOP of the
                // artwork and cover it. Convert the Background to a normal layer
                // first so the fill can go truly behind the artwork.
                var bottomLayer = tempDoc.layers[tempDoc.layers.length - 1];
                if (bottomLayer.isBackgroundLayer) {
                    bottomLayer.isBackgroundLayer = false;
                }

                // Add background color layer at bottom
                var bgLayer = tempDoc.artLayers.add();
                bgLayer.name = "Background_" + variant.name;
                bgLayer.move(tempDoc, ElementPlacement.PLACEATEND);
                tempDoc.activeLayer = bgLayer;
                tempDoc.selection.selectAll();
                tempDoc.selection.fill(variant.color);
                tempDoc.selection.deselect();
                tempDoc.flatten();

                var ext = solidFormat === "JPEG" ? ".jpg" : ".png";
                var outFile = new File(outputDir.fsName + "/" + baseName + "_" + variant.name + ext);
                if (solidFormat === "JPEG") {
                    var jpgOpts = new JPEGSaveOptions();
                    jpgOpts.quality = 10;
                    tempDoc.saveAs(outFile, jpgOpts, true);
                } else {
                    var pngOpts = new PNGSaveOptions();
                    pngOpts.compression = 6;
                    tempDoc.saveAs(outFile, pngOpts, true);
                }
            } else {
                // Transparent: save as PNG. Do NOT flatten here — flatten()
                // fills transparency with white; PNG saveAs composites the
                // layers itself and preserves the alpha channel.
                var pngFile = new File(outputDir.fsName + "/" + baseName + "_transparent.png");
                var pngOpts2 = new PNGSaveOptions();
                pngOpts2.compression = 6;
                tempDoc.saveAs(pngFile, pngOpts2, true);
            }

            tempDoc.close(SaveOptions.DONOTSAVECHANGES);
            exported++;
        }

        alert("Exported " + exported + " background variants.");

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function clampChannel(v) {
        v = parseInt(v, 10);
        if (isNaN(v)) v = 0;
        if (v < 0) v = 0;
        if (v > 255) v = 255;
        return v;
    }

    function makeSolidColor(r, g, b) {
        var c = new SolidColor();
        c.rgb.red = clampChannel(r);
        c.rgb.green = clampChannel(g);
        c.rgb.blue = clampChannel(b);
        return c;
    }
})();
