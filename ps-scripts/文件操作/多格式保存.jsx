/*
 * MultiFormatSave.jsx
 * Saves the current document in multiple formats simultaneously.
 * Creates a subfolder for each format. Great for web/print workflows.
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

        var dlg = new Window("dialog", "Multi-Format Save");

        var destPanel = dlg.add("panel", undefined, "Save Location");
        destPanel.orientation = "row";
        // doc.path throws on a never-saved document; fall back to the desktop.
        var defaultPath;
        try { defaultPath = doc.path.fsName; } catch (ePath) { defaultPath = Folder.desktop.fsName; }
        var destField = destPanel.add("edittext", undefined, defaultPath);
        destField.characters = 40;
        var destBtn = destPanel.add("button", undefined, "Browse...");

        var namePanel = dlg.add("panel", undefined, "Base Filename");
        var nameField = namePanel.add("edittext", undefined, doc.name.replace(/\.[^.]+$/, ""));
        nameField.characters = 30;

        var fmtPanel = dlg.add("panel", undefined, "Select Formats");
        fmtPanel.orientation = "column";
        fmtPanel.alignChildren = ["left", "center"];
        var chkJpg = fmtPanel.add("checkbox", undefined, "JPEG (Quality 10)");
        chkJpg.value = true;
        var jpgQualGrp = fmtPanel.add("group");
        jpgQualGrp.add("statictext", undefined, "    JPEG Quality:");
        var jpgQualField = jpgQualGrp.add("edittext", undefined, "10");
        jpgQualField.characters = 4;
        var chkPng = fmtPanel.add("checkbox", undefined, "PNG");
        chkPng.value = true;
        var chkTiff = fmtPanel.add("checkbox", undefined, "TIFF (LZW compressed)");
        chkTiff.value = false;
        var chkPsd = fmtPanel.add("checkbox", undefined, "PSD (with layers)");
        chkPsd.value = false;
        var chkPdf = fmtPanel.add("checkbox", undefined, "PDF");
        chkPdf.value = false;

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.alignChildren = ["left", "center"];
        var subfolders = optPanel.add("checkbox", undefined, "Create subfolders per format");
        subfolders.value = true;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Save All", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        destBtn.onClick = function () {
            var f = Folder.selectDialog("Save location");
            if (f) destField.text = f.fsName;
        };

        if (dlg.show() !== 1) return;

        var basePath = destField.text;
        var baseName = nameField.text;
        if (!baseName) { alert("Please enter a base filename."); return; }
        var useSubs = subfolders.value;
        var jpgQuality = parseInt(jpgQualField.text, 10);
        if (isNaN(jpgQuality)) jpgQuality = 10;
        if (jpgQuality < 0) jpgQuality = 0;
        if (jpgQuality > 12) jpgQuality = 12;
        var saved = [];
        var failed = [];

        if (chkJpg.value) {
            try {
                var jpgDir = getOutputDir(basePath, "JPEG", useSubs);
                var jpgFile = new File(jpgDir.fsName + "/" + baseName + ".jpg");
                var jpgOpts = new JPEGSaveOptions();
                jpgOpts.quality = jpgQuality;
                jpgOpts.embedColorProfile = true;
                var tempDoc = doc.duplicate(baseName + "_flat");
                try {
                    tempDoc.flatten();
                    tempDoc.saveAs(jpgFile, jpgOpts, true);
                } finally {
                    tempDoc.close(SaveOptions.DONOTSAVECHANGES);
                }
                saved.push("JPEG");
            } catch (eJpg) {
                failed.push("JPEG: " + eJpg.message);
            }
        }

        if (chkPng.value) {
            try {
                var pngDir = getOutputDir(basePath, "PNG", useSubs);
                var pngFile = new File(pngDir.fsName + "/" + baseName + ".png");
                var pngOpts = new PNGSaveOptions();
                pngOpts.compression = 6;
                pngOpts.interlaced = false;
                var tempDoc2 = doc.duplicate(baseName + "_flat2");
                try {
                    tempDoc2.flatten();
                    tempDoc2.saveAs(pngFile, pngOpts, true);
                } finally {
                    tempDoc2.close(SaveOptions.DONOTSAVECHANGES);
                }
                saved.push("PNG");
            } catch (ePng) {
                failed.push("PNG: " + ePng.message);
            }
        }

        if (chkTiff.value) {
            try {
                var tifDir = getOutputDir(basePath, "TIFF", useSubs);
                var tifFile = new File(tifDir.fsName + "/" + baseName + ".tif");
                var tifOpts = new TiffSaveOptions();
                tifOpts.imageCompression = TIFFEncoding.TIFFLZW;
                tifOpts.layers = true;
                tifOpts.embedColorProfile = true;
                doc.saveAs(tifFile, tifOpts, true);
                saved.push("TIFF");
            } catch (eTif) {
                failed.push("TIFF: " + eTif.message);
            }
        }

        if (chkPsd.value) {
            try {
                var psdDir = getOutputDir(basePath, "PSD", useSubs);
                var psdFile = new File(psdDir.fsName + "/" + baseName + ".psd");
                var psdOpts = new PhotoshopSaveOptions();
                psdOpts.layers = true;
                psdOpts.embedColorProfile = true;
                doc.saveAs(psdFile, psdOpts, true);
                saved.push("PSD");
            } catch (ePsd) {
                failed.push("PSD: " + ePsd.message);
            }
        }

        if (chkPdf.value) {
            try {
                var pdfDir = getOutputDir(basePath, "PDF", useSubs);
                var pdfFile = new File(pdfDir.fsName + "/" + baseName + ".pdf");
                var pdfOpts = new PDFSaveOptions();
                pdfOpts.embedColorProfile = true;
                pdfOpts.preserveEditing = true;
                doc.saveAs(pdfFile, pdfOpts, true);
                saved.push("PDF");
            } catch (ePdf) {
                failed.push("PDF: " + ePdf.message);
            }
        }

        var msg = "Saved in " + saved.length + " formats:\n" + saved.join(", ");
        if (failed.length > 0) {
            msg += "\n\nFailed (" + failed.length + "):\n" + failed.join("\n");
        }
        alert(msg);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function getOutputDir(basePath, formatName, useSubs) {
        if (useSubs) {
            var sub = new Folder(basePath + "/" + formatName);
            if (!sub.exists) sub.create();
            return sub;
        }
        return new Folder(basePath);
    }
})();
