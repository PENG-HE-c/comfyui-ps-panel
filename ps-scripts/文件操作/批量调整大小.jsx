/*
 * BatchResize.jsx
 * Resizes all images in a selected folder to specified dimensions.
 * Supports fit-within, stretch, and fill modes.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var originalRulerUnits = app.preferences.rulerUnits;
    var originalDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        // Build UI
        var dlg = new Window("dialog", "Batch Resize Images");
        var srcPanel = dlg.add("panel", undefined, "Source");
        srcPanel.orientation = "row";
        srcPanel.alignChildren = ["fill", "center"];
        var srcPath = srcPanel.add("edittext", undefined, "");
        srcPath.characters = 40;
        var srcBtn = srcPanel.add("button", undefined, "Browse...");

        var destPanel = dlg.add("panel", undefined, "Destination");
        destPanel.orientation = "row";
        destPanel.alignChildren = ["fill", "center"];
        var destPath = destPanel.add("edittext", undefined, "");
        destPath.characters = 40;
        var destBtn = destPanel.add("button", undefined, "Browse...");

        var sizePanel = dlg.add("panel", undefined, "Size");
        sizePanel.orientation = "column";
        sizePanel.alignChildren = ["left", "center"];
        var wGroup = sizePanel.add("group");
        wGroup.add("statictext", undefined, "Width (px):");
        var widthInput = wGroup.add("edittext", undefined, "1920");
        widthInput.characters = 8;
        var hGroup = sizePanel.add("group");
        hGroup.add("statictext", undefined, "Height (px):");
        var heightInput = hGroup.add("edittext", undefined, "1080");
        heightInput.characters = 8;

        var modeGroup = sizePanel.add("group");
        modeGroup.add("statictext", undefined, "Mode:");
        var modeDropdown = modeGroup.add("dropdownlist", undefined, [
            "Fit Within (maintain ratio)",
            "Stretch to Exact",
            "Fill (crop excess)"
        ]);
        modeDropdown.selection = 0;

        var resampleGroup = sizePanel.add("group");
        resampleGroup.add("statictext", undefined, "Resample:");
        var resampleDropdown = resampleGroup.add("dropdownlist", undefined, [
            "Bicubic Automatic",
            "Bicubic Sharper (reduce)",
            "Bicubic Smoother (enlarge)",
            "Bilinear",
            "Nearest Neighbor"
        ]);
        resampleDropdown.selection = 0;

        var formatPanel = dlg.add("panel", undefined, "Output Format");
        formatPanel.orientation = "row";
        var formatDropdown = formatPanel.add("dropdownlist", undefined, [
            "JPEG", "PNG", "TIFF", "PSD"
        ]);
        formatDropdown.selection = 0;
        formatPanel.add("statictext", undefined, "Quality:");
        var qualityInput = formatPanel.add("edittext", undefined, "10");
        qualityInput.characters = 4;

        var btnGroup = dlg.add("group");
        btnGroup.add("button", undefined, "OK", { name: "ok" });
        btnGroup.add("button", undefined, "Cancel", { name: "cancel" });

        var sourceFolder, destFolder;
        srcBtn.onClick = function () {
            sourceFolder = Folder.selectDialog("Select source folder");
            if (sourceFolder) srcPath.text = sourceFolder.fsName;
        };
        destBtn.onClick = function () {
            destFolder = Folder.selectDialog("Select destination folder");
            if (destFolder) destPath.text = destFolder.fsName;
        };

        if (dlg.show() !== 1) return;

        sourceFolder = new Folder(srcPath.text);
        destFolder = new Folder(destPath.text);

        if (!sourceFolder.exists) { alert("Source folder not found."); return; }
        if (!destFolder.exists) destFolder.create();

        var targetW = parseInt(widthInput.text, 10);
        var targetH = parseInt(heightInput.text, 10);
        if (isNaN(targetW) || targetW <= 0 || isNaN(targetH) || targetH <= 0) {
            alert("Please enter valid width and height values greater than 0.");
            return;
        }
        var jpegQuality = parseInt(qualityInput.text, 10);
        if (isNaN(jpegQuality)) jpegQuality = 10;
        if (jpegQuality < 1) jpegQuality = 1;
        if (jpegQuality > 12) jpegQuality = 12;
        var resizeMode = modeDropdown.selection.index;
        var outputFormat = formatDropdown.selection.text;
        var resampleMethods = [
            ResampleMethod.BICUBICAUTOMATIC,
            ResampleMethod.BICUBICSHARPER,
            ResampleMethod.BICUBICSMOOTHER,
            ResampleMethod.BILINEAR,
            ResampleMethod.NEARESTNEIGHBOR
        ];
        var chosenResample = resampleMethods[resampleDropdown.selection.index];

        var imageFiles = getImageFiles(sourceFolder);
        var processedCount = 0;

        for (var i = 0; i < imageFiles.length; i++) {
            var doc = null;
            try {
                doc = app.open(imageFiles[i]);
                resizeDocument(doc, targetW, targetH, resizeMode, chosenResample);
                // GIF sources open in Indexed mode, which the JPEG save rejects.
                if (doc.mode === DocumentMode.INDEXEDCOLOR) { doc.changeMode(ChangeMode.RGB); }
                saveDocument(doc, destFolder, outputFormat, jpegQuality);
                doc.close(SaveOptions.DONOTSAVECHANGES);
                doc = null;
                processedCount++;
            } catch (fileErr) {
                // Skip problematic files, but never leave them open
                try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
            }
        }

        alert("Batch resize complete.\nProcessed: " + processedCount + " of " + imageFiles.length + " files.");

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = originalRulerUnits;
        app.displayDialogs = originalDialogMode;
    }

    function getImageFiles(folder) {
        var allFiles = folder.getFiles();
        var images = [];
        var extensions = /\.(jpe?g|png|tiff?|psd|bmp|gif)$/i;
        for (var i = 0; i < allFiles.length; i++) {
            if (allFiles[i] instanceof File && extensions.test(allFiles[i].name)) {
                images.push(allFiles[i]);
            }
        }
        return images;
    }

    function resizeDocument(doc, targetW, targetH, mode, resample) {
        var docW = doc.width.as("px");
        var docH = doc.height.as("px");

        if (mode === 0) {
            // Fit within
            var ratioW = targetW / docW;
            var ratioH = targetH / docH;
            var ratio = Math.min(ratioW, ratioH);
            var newW = Math.round(docW * ratio);
            var newH = Math.round(docH * ratio);
            doc.resizeImage(UnitValue(newW, "px"), UnitValue(newH, "px"), doc.resolution, resample);
        } else if (mode === 1) {
            // Stretch to exact
            doc.resizeImage(UnitValue(targetW, "px"), UnitValue(targetH, "px"), doc.resolution, resample);
        } else if (mode === 2) {
            // Fill and crop
            var ratioW = targetW / docW;
            var ratioH = targetH / docH;
            var ratio = Math.max(ratioW, ratioH);
            var newW = Math.round(docW * ratio);
            var newH = Math.round(docH * ratio);
            doc.resizeImage(UnitValue(newW, "px"), UnitValue(newH, "px"), doc.resolution, resample);
            doc.resizeCanvas(UnitValue(targetW, "px"), UnitValue(targetH, "px"), AnchorPosition.MIDDLECENTER);
        }
    }

    function saveDocument(doc, folder, format, quality) {
        var baseName = doc.name.replace(/\.[^.]+$/, "");
        var saveFile;

        if (format === "JPEG") {
            saveFile = uniqueFile(new File(folder.fsName + "/" + baseName + ".jpg"));
            var jpgOpts = new JPEGSaveOptions();
            jpgOpts.quality = quality;
            jpgOpts.embedColorProfile = true;
            doc.saveAs(saveFile, jpgOpts, true);
        } else if (format === "PNG") {
            saveFile = uniqueFile(new File(folder.fsName + "/" + baseName + ".png"));
            var pngOpts = new PNGSaveOptions();
            pngOpts.compression = 6;
            pngOpts.interlaced = false;
            doc.saveAs(saveFile, pngOpts, true);
        } else if (format === "TIFF") {
            saveFile = uniqueFile(new File(folder.fsName + "/" + baseName + ".tif"));
            var tifOpts = new TiffSaveOptions();
            tifOpts.imageCompression = TIFFEncoding.TIFFLZW;
            tifOpts.embedColorProfile = true;
            doc.saveAs(saveFile, tifOpts, true);
        } else if (format === "PSD") {
            saveFile = uniqueFile(new File(folder.fsName + "/" + baseName + ".psd"));
            var psdOpts = new PhotoshopSaveOptions();
            psdOpts.layers = true;
            psdOpts.embedColorProfile = true;
            doc.saveAs(saveFile, psdOpts, true);
        }
    }

    function uniqueFile(file) {
        if (!file.exists) return file;
        var dir = file.parent.fsName;
        var name = decodeURI(file.name);
        var dot = name.lastIndexOf(".");
        var base = dot >= 0 ? name.substring(0, dot) : name;
        var ext = dot >= 0 ? name.substring(dot) : "";
        var n = 1, candidate;
        do {
            candidate = new File(dir + "/" + base + "_" + n + ext);
            n++;
        } while (candidate.exists && n < 10000);
        return candidate;
    }
})();
