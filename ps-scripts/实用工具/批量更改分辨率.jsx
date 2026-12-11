/*
 * BatchResolutionChanger.jsx
 * Changes the resolution (DPI) of images without resampling.
 * Useful for preparing images for print or web.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Batch Resolution Changer");

        var srcPanel = dlg.add("panel", undefined, "Source Folder");
        srcPanel.orientation = "row";
        var srcField = srcPanel.add("edittext", undefined, "");
        srcField.characters = 35;
        var srcBtn = srcPanel.add("button", undefined, "Browse...");

        var resPanel = dlg.add("panel", undefined, "New Resolution");
        resPanel.orientation = "column";
        resPanel.alignChildren = ["left", "center"];
        var resGrp = resPanel.add("group");
        resGrp.add("statictext", undefined, "Resolution (PPI):");
        var resField = resGrp.add("edittext", undefined, "300");
        resField.characters = 6;

        var resampleChk = resPanel.add("checkbox", undefined, "Resample image (changes pixel dimensions)");
        resampleChk.value = false;
        resPanel.add("statictext", undefined, "   Unchecked = only changes DPI metadata");

        var outPanel = dlg.add("panel", undefined, "Output");
        outPanel.alignChildren = ["left", "center"];
        var overwriteChk = outPanel.add("checkbox", undefined, "Overwrite originals in place");
        overwriteChk.value = false;
        outPanel.add("statictext", undefined, "   Unchecked = save copies to a 'resolution_changed' subfolder");

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Apply", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var sourceDir = new Folder(srcField.text);
        if (!sourceDir.exists) { alert("Source not found."); return; }

        var newRes = parseInt(resField.text, 10);
        if (isNaN(newRes) || newRes <= 0) { alert("Enter a valid resolution (PPI greater than 0)."); return; }
        var doResample = resampleChk.value;
        var saveInPlace = overwriteChk.value;

        // When not saving in place, write copies to a subfolder so originals are untouched.
        var outDir = null;
        if (!saveInPlace) {
            outDir = new Folder(sourceDir.fsName + "/resolution_changed");
            if (!outDir.exists && !outDir.create()) {
                alert("Could not create output folder:\n" + outDir.fsName);
                return;
            }
        }

        var files = getImages(sourceDir);
        var processed = 0;
        var failed = 0;

        for (var i = 0; i < files.length; i++) {
            var doc = null;
            try {
                doc = app.open(files[i]);

                if (doResample) {
                    // Scale pixel dimensions so the PHYSICAL size (inches/cm) is preserved
                    // at the new resolution; resizing to the current pixel size would be a no-op.
                    var sc = newRes / doc.resolution;
                    doc.resizeImage(UnitValue(Math.round(doc.width.as("px") * sc), "px"),
                                    UnitValue(Math.round(doc.height.as("px") * sc), "px"),
                                    newRes, ResampleMethod.BICUBIC);
                } else {
                    doc.resizeImage(undefined, undefined, newRes, ResampleMethod.NONE);
                }

                if (saveInPlace) {
                    doc.save(); // overwrite the original in place
                } else {
                    saveChangedCopy(doc, files[i], outDir); // write a copy, leave the original untouched
                }
                processed++;
            } catch (err) {
                failed++;
            } finally {
                if (doc) { try { doc.close(SaveOptions.DONOTSAVECHANGES); } catch (eC) {} }
            }
        }

        alert("Changed resolution to " + newRes + " PPI for " + processed + " files." +
              (failed > 0 ? "\n" + failed + " file(s) failed." : "") +
              (outDir ? "\nSaved copies to: " + outDir.fsName : "\n(Originals overwritten in place.)"));

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function getImages(folder) {
        var items = folder.getFiles();
        var result = [];
        var pattern = /\.(jpe?g|png|tiff?|psd|bmp)$/i;
        for (var i = 0; i < items.length; i++) {
            if (items[i] instanceof File && pattern.test(items[i].name)) result.push(items[i]);
        }
        return result;
    }

    // Save a copy using format-appropriate options derived from the source extension.
    // Formats without a matching save handler (e.g. BMP) are saved as a PSD copy.
    function saveChangedCopy(doc, srcFile, outDir) {
        var base = srcFile.name.replace(/\.[^.]+$/, "");
        var m = srcFile.name.match(/\.[^.]+$/);
        var ext = m ? m[0].toLowerCase() : "";
        var outFile, opts;
        if (ext === ".jpg" || ext === ".jpeg") {
            outFile = new File(outDir.fsName + "/" + base + ".jpg");
            opts = new JPEGSaveOptions();
            opts.quality = 10;
            opts.embedColorProfile = true;
        } else if (ext === ".png") {
            outFile = new File(outDir.fsName + "/" + base + ".png");
            opts = new PNGSaveOptions();
        } else if (ext === ".tif" || ext === ".tiff") {
            outFile = new File(outDir.fsName + "/" + base + ".tif");
            opts = new TiffSaveOptions();
            opts.imageCompression = TIFFEncoding.TIFFLZW;
            opts.embedColorProfile = true;
        } else {
            outFile = new File(outDir.fsName + "/" + base + ".psd");
            opts = new PhotoshopSaveOptions();
        }
        doc.saveAs(outFile, opts, true);
    }
})();
