/*
 * BatchConvertFormat.jsx
 * Converts all images in a folder from one format to another.
 * Supports JPEG, PNG, TIFF, PSD, BMP, and GIF output.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedRulerUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Batch Convert Format");

        var ioPanel = dlg.add("panel", undefined, "Folders");
        ioPanel.orientation = "column";
        ioPanel.alignChildren = ["fill", "center"];

        var srcGrp = ioPanel.add("group");
        srcGrp.add("statictext", undefined, "Source:");
        var srcField = srcGrp.add("edittext", undefined, "");
        srcField.characters = 35;
        var srcBrowse = srcGrp.add("button", undefined, "...");

        var dstGrp = ioPanel.add("group");
        dstGrp.add("statictext", undefined, "Output:");
        var dstField = dstGrp.add("edittext", undefined, "");
        dstField.characters = 35;
        var dstBrowse = dstGrp.add("button", undefined, "...");

        var includeSubfolders = ioPanel.add("checkbox", undefined, "Include subfolders");
        includeSubfolders.value = false;

        var optPanel = dlg.add("panel", undefined, "Output Settings");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];

        var fmtGrp = optPanel.add("group");
        fmtGrp.add("statictext", undefined, "Format:");
        var formatList = fmtGrp.add("dropdownlist", undefined, [
            "JPEG", "PNG", "TIFF", "PSD", "BMP", "GIF"
        ]);
        formatList.selection = 0;

        var qualGrp = optPanel.add("group");
        qualGrp.add("statictext", undefined, "JPEG Quality (1-12):");
        var qualField = qualGrp.add("edittext", undefined, "10");
        qualField.characters = 4;

        var flattenCheck = optPanel.add("checkbox", undefined, "Flatten before saving");
        flattenCheck.value = true;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Convert", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBrowse.onClick = function () {
            var f = Folder.selectDialog("Select source folder");
            if (f) srcField.text = f.fsName;
        };
        dstBrowse.onClick = function () {
            var f = Folder.selectDialog("Select output folder");
            if (f) dstField.text = f.fsName;
        };

        if (dlg.show() !== 1) return;

        var inputFolder = new Folder(srcField.text);
        var outputFolder = new Folder(dstField.text);
        if (!inputFolder.exists) { alert("Source folder not found."); return; }
        if (!outputFolder.exists && !outputFolder.create()) { alert("Could not create output folder:\n" + outputFolder.fsName); return; }

        var targetFormat = formatList.selection.text;
        var jpgQuality = parseInt(qualField.text, 10);
        if (isNaN(jpgQuality)) jpgQuality = 10;
        if (jpgQuality < 0) jpgQuality = 0;
        if (jpgQuality > 12) jpgQuality = 12;
        var shouldFlatten = flattenCheck.value;
        var recursive = includeSubfolders.value;

        var files = collectImages(inputFolder, recursive);
        var count = 0;
        var errors = 0;

        for (var i = 0; i < files.length; i++) {
            var doc = null;
            try {
                doc = app.open(files[i]);
                if (shouldFlatten && doc.layers.length > 1) doc.flatten();

                var baseName = doc.name.replace(/\.[^.]+$/, "");
                saveInFormat(doc, outputFolder, baseName, targetFormat, jpgQuality);
                doc.close(SaveOptions.DONOTSAVECHANGES);
                doc = null;
                count++;
            } catch (err) {
                errors++;
                try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
            }
        }

        alert("Conversion complete.\nConverted " + count + " of " + files.length + " files to " + targetFormat + "." +
              (errors > 0 ? "\n" + errors + " failed." : ""));

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedRulerUnits;
        app.displayDialogs = savedDialogMode;
    }

    function collectImages(folder, recursive) {
        var result = [];
        var items = folder.getFiles();
        // No RAW formats: app.open on RAW files blocks on the Camera Raw dialog.
        var imgPattern = /\.(jpe?g|png|tiff?|psd|bmp|gif)$/i;

        for (var i = 0; i < items.length; i++) {
            if (items[i] instanceof Folder && recursive) {
                result = result.concat(collectImages(items[i], true));
            } else if (items[i] instanceof File && imgPattern.test(items[i].name)) {
                result.push(items[i]);
            }
        }
        return result;
    }

    function saveInFormat(doc, folder, name, format, quality) {
        var ext, opts;

        switch (format) {
            case "JPEG":
                ext = "jpg";
                opts = new JPEGSaveOptions();
                opts.quality = quality;
                opts.embedColorProfile = true;
                opts.formatOptions = FormatOptions.OPTIMIZEDBASELINE;
                break;
            case "PNG":
                ext = "png";
                opts = new PNGSaveOptions();
                opts.compression = 6;
                opts.interlaced = false;
                break;
            case "TIFF":
                ext = "tif";
                opts = new TiffSaveOptions();
                opts.imageCompression = TIFFEncoding.TIFFLZW;
                opts.embedColorProfile = true;
                break;
            case "PSD":
                ext = "psd";
                opts = new PhotoshopSaveOptions();
                opts.layers = true;
                opts.embedColorProfile = true;
                break;
            case "BMP":
                ext = "bmp";
                opts = new BMPSaveOptions();
                opts.depth = BMPDepthType.TWENTYFOUR;
                break;
            case "GIF":
                ext = "gif";
                if (doc.mode !== DocumentMode.INDEXEDCOLOR) {
                    // Indexed conversion needs an 8-bit RGB source; Bitmap must hop through Grayscale.
                    if (doc.mode === DocumentMode.BITMAP) { doc.changeMode(ChangeMode.GRAYSCALE); }
                    if (doc.bitsPerChannel !== BitsPerChannelType.EIGHT) doc.bitsPerChannel = BitsPerChannelType.EIGHT;
                    if (doc.mode !== DocumentMode.RGB) { doc.changeMode(ChangeMode.RGB); }
                    doc.changeMode(ChangeMode.INDEXEDCOLOR);
                }
                opts = new GIFSaveOptions();
                opts.colors = 256;
                opts.dither = Dither.DIFFUSION;
                break;
        }

        // Uniquify to avoid collisions (esp. "include subfolders", which flattens the tree into one folder).
        var outFile = uniqueFile(folder.fsName, name, ext);
        doc.saveAs(outFile, opts, true);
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
