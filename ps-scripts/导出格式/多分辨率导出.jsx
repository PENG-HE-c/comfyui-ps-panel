/*
 * MultiResolutionExport.jsx
 * Exports the current document at multiple resolutions (1x, 2x, 3x).
 * Essential for mobile app and web development workflows.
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

        var dlg = new Window("dialog", "Multi-Resolution Export");

        var destPanel = dlg.add("panel", undefined, "Output Folder");
        destPanel.orientation = "row";
        var destField = destPanel.add("edittext", undefined, (function () { try { return doc.path.fsName; } catch (e) { return Folder.desktop.fsName; } })());
        destField.characters = 40;
        var destBtn = destPanel.add("button", undefined, "Browse...");

        var namePanel = dlg.add("panel", undefined, "Base Name");
        var nameField = namePanel.add("edittext", undefined, doc.name.replace(/\.[^.]+$/, ""));
        nameField.characters = 30;

        var scalePanel = dlg.add("panel", undefined, "Scales");
        scalePanel.orientation = "column";
        scalePanel.alignChildren = ["left", "center"];
        var scale1x = scalePanel.add("checkbox", undefined, "1x (original)");
        scale1x.value = true;
        var scale15x = scalePanel.add("checkbox", undefined, "1.5x");
        scale15x.value = false;
        var scale2x = scalePanel.add("checkbox", undefined, "2x");
        scale2x.value = true;
        var scale3x = scalePanel.add("checkbox", undefined, "3x");
        scale3x.value = true;
        var scale4x = scalePanel.add("checkbox", undefined, "4x");
        scale4x.value = false;

        var customGrp = scalePanel.add("group");
        var customChk = customGrp.add("checkbox", undefined, "Custom:");
        customChk.value = false;
        var customField = customGrp.add("edittext", undefined, "0.5");
        customField.characters = 6;
        customGrp.add("statictext", undefined, "x");

        var fmtPanel = dlg.add("panel", undefined, "Format & Options");
        fmtPanel.orientation = "column";
        fmtPanel.alignChildren = ["left", "center"];
        var fmtGrp = fmtPanel.add("group");
        fmtGrp.add("statictext", undefined, "Format:");
        var fmtDrop = fmtGrp.add("dropdownlist", undefined, ["PNG", "JPEG", "Both PNG & JPEG"]);
        fmtDrop.selection = 0;

        var namingGrp = fmtPanel.add("group");
        namingGrp.add("statictext", undefined, "Naming:");
        var namingDrop = namingGrp.add("dropdownlist", undefined, [
            "Suffix (@2x, @3x)", "Subfolder (2x/, 3x/)",
            "iOS style (@2x, @3x)", "Android style (mdpi, hdpi, xhdpi)"
        ]);
        namingDrop.selection = 0;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Export", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        destBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) destField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var outputDir = new Folder(destField.text);
        if (!outputDir.exists) outputDir.create();
        var baseName = nameField.text;
        var format = fmtDrop.selection.index;
        var namingStyle = namingDrop.selection.index;

        var scales = [];
        if (scale1x.value) scales.push({ factor: 1, label: "1x" });
        if (scale15x.value) scales.push({ factor: 1.5, label: "1.5x" });
        if (scale2x.value) scales.push({ factor: 2, label: "2x" });
        if (scale3x.value) scales.push({ factor: 3, label: "3x" });
        if (scale4x.value) scales.push({ factor: 4, label: "4x" });
        if (customChk.value) {
            var customScale = parseFloat(customField.text);
            if (isNaN(customScale) || customScale <= 0) {
                alert("Custom scale '" + customField.text + "' is not a valid positive number. Ignoring it.");
            } else {
                // A custom factor equal to a checked preset would produce the
                // same label/filename twice; skip the duplicate.
                var isDuplicate = false;
                for (var d = 0; d < scales.length; d++) {
                    if (scales[d].factor === customScale) { isDuplicate = true; break; }
                }
                if (!isDuplicate) scales.push({ factor: customScale, label: customScale + "x" });
            }
        }

        var androidDensities = { "1x": "mdpi", "1.5x": "hdpi", "2x": "xhdpi", "3x": "xxhdpi", "4x": "xxxhdpi" };
        var exported = 0;

        for (var i = 0; i < scales.length; i++) {
            var scale = scales[i];
            var tempDoc = doc.duplicate(baseName + "_" + scale.label);
            // Flatten only for JPEG-only export: flatten() fills transparency
            // with white, which would destroy the alpha of PNG output. The
            // saveAs calls composite layered documents on their own.
            if (format === 1) tempDoc.flatten();

            if (scale.factor !== 1) {
                var newW = Math.round(tempDoc.width.as("px") * scale.factor);
                var newH = Math.round(tempDoc.height.as("px") * scale.factor);
                tempDoc.resizeImage(UnitValue(newW, "px"), UnitValue(newH, "px"),
                                     tempDoc.resolution, ResampleMethod.BICUBICAUTOMATIC);
            }

            var fileName, saveDir;
            switch (namingStyle) {
                case 0: // Suffix
                    fileName = baseName + (scale.factor === 1 ? "" : "@" + scale.label);
                    saveDir = outputDir;
                    break;
                case 1: // Subfolder
                    fileName = baseName;
                    saveDir = new Folder(outputDir.fsName + "/" + scale.label);
                    if (!saveDir.exists) saveDir.create();
                    break;
                case 2: // iOS
                    fileName = baseName + (scale.factor === 1 ? "" : "@" + scale.label);
                    saveDir = outputDir;
                    break;
                case 3: // Android
                    var density = androidDensities[scale.label] || "custom_" + scale.label;
                    saveDir = new Folder(outputDir.fsName + "/drawable-" + density);
                    if (!saveDir.exists) saveDir.create();
                    fileName = baseName;
                    break;
            }

            if (format === 0 || format === 2) { // PNG
                var pngFile = new File(saveDir.fsName + "/" + fileName + ".png");
                var pngOpts = new PNGSaveOptions();
                pngOpts.compression = 6;
                tempDoc.saveAs(pngFile, pngOpts, true);
                exported++;
            }
            if (format === 1 || format === 2) { // JPEG
                var jpgFile = new File(saveDir.fsName + "/" + fileName + ".jpg");
                var jpgOpts = new JPEGSaveOptions();
                jpgOpts.quality = 10;
                tempDoc.saveAs(jpgFile, jpgOpts, true);
                exported++;
            }

            tempDoc.close(SaveOptions.DONOTSAVECHANGES);
        }

        alert("Exported " + exported + " files at " + scales.length + " scales.");

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }
})();
