/*
 * BatchColorProfileConvert.jsx
 * Converts color profiles for all images in a folder.
 * Essential for print/web workflow transitions.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Batch Color Profile Converter");

        var srcPanel = dlg.add("panel", undefined, "Source Folder");
        srcPanel.orientation = "row";
        var srcField = srcPanel.add("edittext", undefined, "");
        srcField.characters = 35;
        var srcBtn = srcPanel.add("button", undefined, "Browse...");

        var outPanel = dlg.add("panel", undefined, "Output Folder (blank = overwrite)");
        outPanel.orientation = "row";
        var outField = outPanel.add("edittext", undefined, "");
        outField.characters = 35;
        var outBtn = outPanel.add("button", undefined, "Browse...");

        var profilePanel = dlg.add("panel", undefined, "Target Profile");
        profilePanel.orientation = "column";
        profilePanel.alignChildren = ["left", "center"];
        var profileDrop = profilePanel.add("dropdownlist", undefined, [
            "sRGB IEC61966-2.1",
            "Adobe RGB (1998)",
            "ProPhoto RGB",
            "Apple RGB",
            "U.S. Web Coated (SWOP) v2",
            "Coated FOGRA39",
            "Japan Color 2001 Coated"
        ]);
        profileDrop.selection = 0;

        var intentPanel = dlg.add("panel", undefined, "Rendering Intent");
        var intentDrop = intentPanel.add("dropdownlist", undefined, [
            "Relative Colorimetric", "Perceptual",
            "Saturation", "Absolute Colorimetric"
        ]);
        intentDrop.selection = 0;

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.alignChildren = ["left", "center"];
        var blackPoint = optPanel.add("checkbox", undefined, "Use Black Point Compensation");
        blackPoint.value = true;
        var ditherChk = optPanel.add("checkbox", undefined, "Use Dither");
        ditherChk.value = true;
        var flattenChk = optPanel.add("checkbox", undefined, "Flatten after conversion");
        flattenChk.value = false;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Convert", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };
        outBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) outField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var sourceDir = new Folder(srcField.text);
        if (!sourceDir.exists) { alert("Source folder not found."); return; }
        var outputDir = outField.text ? new Folder(outField.text) : null;
        if (outputDir && !outputDir.exists) {
            if (!outputDir.create()) {
                alert("Could not create output folder:\n" + outputDir.fsName + "\nAborting (0 files converted).");
                return;
            }
        }

        var targetProfile = profileDrop.selection.text;
        var intents = [Intent.RELATIVECOLORIMETRIC, Intent.PERCEPTUAL, Intent.SATURATION, Intent.ABSOLUTECOLORIMETRIC];
        var renderIntent = intents[intentDrop.selection.index];
        var useBPC = blackPoint.value;
        var useDither = ditherChk.value;
        var shouldFlatten = flattenChk.value;

        var files = getImages(sourceDir);
        var converted = 0;
        var errors = 0;
        var pngAsTiff = false;

        for (var i = 0; i < files.length; i++) {
            var doc = null;
            try {
                doc = app.open(files[i]);

                // Check if mode change needed for CMYK profiles
                var isCMYKProfile = targetProfile.indexOf("SWOP") !== -1 ||
                                     targetProfile.indexOf("FOGRA") !== -1 ||
                                     targetProfile.indexOf("Japan Color") !== -1;

                // Bitmap can't change mode directly (route through Grayscale);
                // Indexed must go through RGB before a CMYK conversion.
                if (doc.mode === DocumentMode.BITMAP) doc.changeMode(ChangeMode.GRAYSCALE);
                if (doc.mode === DocumentMode.INDEXEDCOLOR) doc.changeMode(ChangeMode.RGB);

                if (isCMYKProfile && doc.mode !== DocumentMode.CMYK) {
                    doc.changeMode(ChangeMode.CMYK);
                } else if (!isCMYKProfile && doc.mode === DocumentMode.CMYK) {
                    doc.changeMode(ChangeMode.RGB);
                }

                doc.convertProfile(targetProfile, renderIntent, useBPC, useDither);

                if (shouldFlatten && doc.layers.length > 1) doc.flatten();

                if (outputDir) {
                    var ext = files[i].name.match(/\.[^.]+$/)[0];
                    var outFile = new File(outputDir.fsName + "/" + doc.name);
                    if (ext.match(/\.jpe?g$/i)) {
                        var jpgOpts = new JPEGSaveOptions();
                        jpgOpts.quality = 12;
                        jpgOpts.embedColorProfile = true;
                        doc.saveAs(outFile, jpgOpts, true);
                    } else if (ext.match(/\.tiff?$/i)) {
                        var tifOpts = new TiffSaveOptions();
                        tifOpts.embedColorProfile = true;
                        doc.saveAs(outFile, tifOpts, true);
                    } else if (ext.match(/\.png$/i)) {
                        if (doc.mode === DocumentMode.CMYK) {
                            // PNG cannot store CMYK; save as TIFF instead.
                            var tifFile = new File(outputDir.fsName + "/" + doc.name.replace(/\.[^.]+$/, "") + ".tif");
                            var tifOpts2 = new TiffSaveOptions();
                            tifOpts2.imageCompression = TIFFEncoding.TIFFLZW;
                            tifOpts2.embedColorProfile = true;
                            doc.saveAs(tifFile, tifOpts2, true);
                            pngAsTiff = true;
                        } else {
                            doc.saveAs(outFile, new PNGSaveOptions(), true);
                        }
                    } else if (ext.match(/\.psd$/i)) {
                        var psdOpts = new PhotoshopSaveOptions();
                        psdOpts.embedColorProfile = true;
                        doc.saveAs(outFile, psdOpts, true);
                    } else {
                        doc.saveAs(outFile);
                    }
                } else {
                    if (doc.mode === DocumentMode.CMYK && files[i].name.match(/\.png$/i)) {
                        // PNG cannot store CMYK; save a TIFF next to the original.
                        var tifFile2 = new File(files[i].path + "/" + files[i].name.replace(/\.[^.]+$/, "") + ".tif");
                        var tifOpts3 = new TiffSaveOptions();
                        tifOpts3.imageCompression = TIFFEncoding.TIFFLZW;
                        tifOpts3.embedColorProfile = true;
                        doc.saveAs(tifFile2, tifOpts3, true);
                        pngAsTiff = true;
                    } else {
                        doc.save();
                    }
                }

                doc.close(SaveOptions.DONOTSAVECHANGES);
                doc = null;
                converted++;
            } catch (err) {
                errors++;
                try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
            }
        }

        var summary = "Converted " + converted + " files to " + targetProfile + ".";
        if (errors > 0) summary += "\nErrors/skipped: " + errors;
        if (pngAsTiff) summary += "\nPNG sources were saved as TIFF (PNG cannot store CMYK).";
        alert(summary);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function getImages(folder) {
        var items = folder.getFiles();
        var result = [];
        var pattern = /\.(jpe?g|png|tiff?|psd)$/i;
        for (var i = 0; i < items.length; i++) {
            if (items[i] instanceof File && pattern.test(items[i].name)) result.push(items[i]);
        }
        return result;
    }
})();
