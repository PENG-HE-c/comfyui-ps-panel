/*
 * FlattenAndSaveAs.jsx
 * Flattens the document and saves a copy in any format.
 * Preserves the original layered file untouched.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedDialogMode = app.displayDialogs;

    try {
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Flatten & Save As Copy");

        var fmtPanel = dlg.add("panel", undefined, "Format");
        var fmtDrop = fmtPanel.add("dropdownlist", undefined, [
            "JPEG (Quality 10)", "JPEG (Quality 8)", "JPEG (Quality 6)",
            "PNG", "TIFF (LZW)", "PSD (flattened)", "PDF"
        ]);
        fmtDrop.selection = 0;

        var namePanel = dlg.add("panel", undefined, "Filename");
        var nameField = namePanel.add("edittext", undefined,
            doc.name.replace(/\.[^.]+$/, "") + "_flat");
        nameField.characters = 30;

        var destPanel = dlg.add("panel", undefined, "Save To");
        destPanel.orientation = "row";
        // doc.path throws on a never-saved document — default to the desktop.
        var defaultDir;
        try { defaultDir = doc.path.fsName; } catch (ePath) { defaultDir = Folder.desktop.fsName; }
        var destField = destPanel.add("edittext", undefined, defaultDir);
        destField.characters = 35;
        var destBtn = destPanel.add("button", undefined, "...");

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Save", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        destBtn.onClick = function () { var f = Folder.selectDialog("Save to"); if (f) destField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var format = fmtDrop.selection.index;
        var fileName = nameField.text;
        var outputDir = destField.text;

        if (!fileName.replace(/^\s+|\s+$/g, "")) { alert("Please enter a filename."); return; }
        var outFolder = new Folder(outputDir);
        if (!outFolder.exists && !outFolder.create()) {
            alert("Could not create output folder:\n" + outFolder.fsName);
            return;
        }

        // Create flattened copy
        var flatDoc = doc.duplicate(fileName);
        var outFile, opts;
        try {
            flatDoc.flatten();

            switch (format) {
                case 0: case 1: case 2:
                    outFile = new File(outputDir + "/" + fileName + ".jpg");
                    opts = new JPEGSaveOptions();
                    opts.quality = [10, 8, 6][format];
                    opts.embedColorProfile = true;
                    break;
                case 3:
                    outFile = new File(outputDir + "/" + fileName + ".png");
                    opts = new PNGSaveOptions();
                    opts.compression = 6;
                    break;
                case 4:
                    outFile = new File(outputDir + "/" + fileName + ".tif");
                    opts = new TiffSaveOptions();
                    opts.imageCompression = TIFFEncoding.TIFFLZW;
                    opts.embedColorProfile = true;
                    break;
                case 5:
                    outFile = new File(outputDir + "/" + fileName + ".psd");
                    opts = new PhotoshopSaveOptions();
                    opts.embedColorProfile = true;
                    break;
                case 6:
                    outFile = new File(outputDir + "/" + fileName + ".pdf");
                    opts = new PDFSaveOptions();
                    opts.encoding = PDFEncoding.JPEG;
                    opts.jpegQuality = 10;
                    break;
                default:
                    // Guard against opts/outFile being undefined for an unrecognized selection.
                    throw new Error("Unknown format.");
            }

            // Avoid silently overwriting an existing file: append _1/_2/... before the extension.
            var ext = outFile.name.replace(/^.*\./, "");
            var dupIndex = 1;
            while (outFile.exists) {
                outFile = new File(outputDir + "/" + fileName + "_" + dupIndex + "." + ext);
                dupIndex++;
            }

            flatDoc.saveAs(outFile, opts, true);
        } finally {
            // Close the flattened duplicate even if saveAs throws, so it never leaks open.
            try { flatDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (eClose) {}
        }

        alert("Saved flattened copy:\n" + outFile.fsName);

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.displayDialogs = savedDialogMode;
    }
})();
