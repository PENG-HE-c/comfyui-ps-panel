/*
 * BatchRotateImages.jsx
 * Rotates all images in a folder by a specified angle.
 * Includes options for 90/180/270 degree quick rotations.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Batch Rotate Images");

        var srcPanel = dlg.add("panel", undefined, "Source Folder");
        srcPanel.orientation = "row";
        var srcField = srcPanel.add("edittext", undefined, "");
        srcField.characters = 35;
        var srcBtn = srcPanel.add("button", undefined, "Browse...");

        var rotPanel = dlg.add("panel", undefined, "Rotation");
        rotPanel.orientation = "column";
        rotPanel.alignChildren = ["left", "center"];
        var rotDrop = rotPanel.add("dropdownlist", undefined, [
            "90\u00B0 Clockwise",
            "90\u00B0 Counter-clockwise",
            "180\u00B0",
            "Custom angle",
            "Flip Horizontal",
            "Flip Vertical"
        ]);
        rotDrop.selection = 0;

        var angleGrp = rotPanel.add("group");
        angleGrp.add("statictext", undefined, "Custom angle:");
        var angleField = angleGrp.add("edittext", undefined, "15");
        angleField.characters = 6;
        angleGrp.add("statictext", undefined, "\u00B0");

        var overwrite = dlg.add("checkbox", undefined, "Overwrite originals (otherwise save to subfolder)");
        overwrite.value = false;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Rotate", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var sourceDir = new Folder(srcField.text);
        if (!sourceDir.exists) { alert("Source not found."); return; }

        var outputDir = sourceDir;
        if (!overwrite.value) {
            outputDir = new Folder(sourceDir.fsName + "/rotated");
            if (!outputDir.exists && !outputDir.create()) { alert("Could not create output folder:\n" + outputDir.fsName); return; }
        }

        var rotIdx = rotDrop.selection.index;
        var customAngle = parseFloat(angleField.text);
        if (rotIdx === 3 && isNaN(customAngle)) {
            alert("Please enter a valid custom angle (number of degrees).");
            return;
        }
        var files = getImages(sourceDir);
        var processed = 0;
        var errors = 0;

        for (var i = 0; i < files.length; i++) {
            var doc = null;
            try {
                doc = app.open(files[i]);

                switch (rotIdx) {
                    case 0: doc.rotateCanvas(90); break;
                    case 1: doc.rotateCanvas(-90); break;
                    case 2: doc.rotateCanvas(180); break;
                    case 3: doc.rotateCanvas(customAngle); break;
                    case 4: doc.flipCanvas(Direction.HORIZONTAL); break;
                    case 5: doc.flipCanvas(Direction.VERTICAL); break;
                }

                if (overwrite.value) {
                    doc.save();
                } else {
                    var baseName = doc.name.replace(/\.[^.]+$/, "");
                    var extMatch = doc.name.match(/\.[^.]+$/);
                    var ext = extMatch ? extMatch[0] : ".psd";
                    var outFile = new File(outputDir.fsName + "/" + baseName + ext);
                    if (ext.match(/\.jpe?g$/i)) {
                        doc.flatten();
                        var jpgOpts = new JPEGSaveOptions();
                        jpgOpts.quality = 10;
                        doc.saveAs(outFile, jpgOpts, true);
                    } else if (ext.match(/\.png$/i)) {
                        doc.flatten();
                        doc.saveAs(outFile, new PNGSaveOptions(), true);
                    } else if (ext.match(/\.tiff?$/i)) {
                        var tifOpts = new TiffSaveOptions();
                        tifOpts.imageCompression = TIFFEncoding.TIFFLZW;
                        tifOpts.layers = true;
                        doc.saveAs(outFile, tifOpts, true);
                    } else if (ext.match(/\.psd$/i)) {
                        var psdOpts = new PhotoshopSaveOptions();
                        psdOpts.layers = true;
                        doc.saveAs(outFile, psdOpts, true);
                    } else if (ext.match(/\.bmp$/i)) {
                        doc.flatten();
                        var bmpOpts = new BMPSaveOptions();
                        bmpOpts.depth = BMPDepthType.TWENTYFOUR;
                        doc.saveAs(outFile, bmpOpts, true);
                    } else {
                        var psdFallback = new PhotoshopSaveOptions();
                        psdFallback.layers = true;
                        doc.saveAs(outFile, psdFallback, true);
                    }
                }

                doc.close(SaveOptions.DONOTSAVECHANGES);
                doc = null;
                processed++;
            } catch (err) {
                errors++;
                try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
            }
        }

        alert("Rotated " + processed + " images." +
              (errors > 0 ? "\n" + errors + " failed." : ""));

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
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
})();
