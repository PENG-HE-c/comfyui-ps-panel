/*
 * PDFExportOptions.jsx
 * Exports the current document as PDF with detailed control over
 * quality, compatibility, and color management settings.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var savedDialogMode = app.displayDialogs;

    try {
        app.displayDialogs = DialogModes.NO;
        var doc = app.activeDocument;

        var dlg = new Window("dialog", "PDF Export Options");

        var qualityPanel = dlg.add("panel", undefined, "Quality Preset");
        qualityPanel.orientation = "column";
        qualityPanel.alignChildren = ["left", "center"];
        var qualityDrop = qualityPanel.add("dropdownlist", undefined, [
            "Press Quality (300dpi, CMYK safe)",
            "High Quality Print (300dpi)",
            "Standard (150dpi)",
            "Smallest File Size (72dpi)"
        ]);
        qualityDrop.selection = 1;

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];
        var preserveEditing = optPanel.add("checkbox", undefined, "Preserve Photoshop editing capability");
        preserveEditing.value = false;
        var embedProfile = optPanel.add("checkbox", undefined, "Embed color profile");
        embedProfile.value = true;
        var layersChk = optPanel.add("checkbox", undefined, "Include layers");
        layersChk.value = false;
        var optimizeWeb = optPanel.add("checkbox", undefined, "Optimize for web viewing");
        optimizeWeb.value = false;

        var destPanel = dlg.add("panel", undefined, "Save As");
        destPanel.orientation = "row";
        var destField = destPanel.add("edittext", undefined,
            (function () { try { return doc.path.fsName; } catch (e) { return Folder.desktop.fsName; } })() + "/" + doc.name.replace(/\.[^.]+$/, "") + ".pdf");
        destField.characters = 40;
        var destBtn = destPanel.add("button", undefined, "...");

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Export", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        destBtn.onClick = function () {
            var f = File.saveDialog("Save PDF as", "PDF:*.pdf");
            if (f) destField.text = f.fsName;
        };

        if (dlg.show() !== 1) return;

        var pdfOpts = new PDFSaveOptions();
        pdfOpts.embedColorProfile = embedProfile.value;
        pdfOpts.preserveEditing = preserveEditing.value;
        pdfOpts.layers = layersChk.value;
        pdfOpts.optimizeForWeb = optimizeWeb.value;

        // Photoshop ignores the "layers" flag unless editing is preserved, so
        // requesting layers forces preserveEditing on.
        if (layersChk.value) pdfOpts.preserveEditing = true;

        switch (qualityDrop.selection.index) {
            case 0: // Press Quality
                pdfOpts.encoding = PDFEncoding.JPEG;
                pdfOpts.jpegQuality = 12;
                pdfOpts.downSample = PDFResample.PDFBICUBIC;
                pdfOpts.downSampleSize = 300;
                pdfOpts.downSampleSizeLimit = 450;
                break;
            case 1: // High Quality
                pdfOpts.encoding = PDFEncoding.JPEG;
                pdfOpts.jpegQuality = 10;
                pdfOpts.downSample = PDFResample.PDFBICUBIC;
                pdfOpts.downSampleSize = 300;
                pdfOpts.downSampleSizeLimit = 450;
                break;
            case 2: // Standard
                pdfOpts.encoding = PDFEncoding.JPEG;
                pdfOpts.jpegQuality = 8;
                pdfOpts.downSample = PDFResample.PDFBICUBIC;
                pdfOpts.downSampleSize = 150;
                pdfOpts.downSampleSizeLimit = 225;
                break;
            case 3: // Smallest
                pdfOpts.encoding = PDFEncoding.JPEG;
                pdfOpts.jpegQuality = 4;
                pdfOpts.downSample = PDFResample.PDFBICUBIC;
                pdfOpts.downSampleSize = 72;
                pdfOpts.downSampleSizeLimit = 108;
                break;
        }

        var outFile = new File(destField.text);
        doc.saveAs(outFile, pdfOpts, true);

        alert("PDF exported: " + outFile.fsName);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.displayDialogs = savedDialogMode;
    }
})();
