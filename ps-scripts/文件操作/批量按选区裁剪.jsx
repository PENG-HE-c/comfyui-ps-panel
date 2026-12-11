/*
 * BatchCropToSelection.jsx
 * Crops all images in a folder to a specified rectangular area.
 * Useful for consistently cropping a batch of screenshots or scans.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Batch Crop");

        var srcPanel = dlg.add("panel", undefined, "Source Folder");
        srcPanel.orientation = "row";
        var srcField = srcPanel.add("edittext", undefined, "");
        srcField.characters = 35;
        var srcBtn = srcPanel.add("button", undefined, "Browse...");

        var outPanel = dlg.add("panel", undefined, "Output Folder");
        outPanel.orientation = "row";
        var outField = outPanel.add("edittext", undefined, "");
        outField.characters = 35;
        var outBtn = outPanel.add("button", undefined, "Browse...");

        var cropPanel = dlg.add("panel", undefined, "Crop Area (px from edges)");
        cropPanel.orientation = "column";
        cropPanel.alignChildren = ["left", "center"];
        var topGrp = cropPanel.add("group");
        topGrp.add("statictext", undefined, "Top:");
        var topField = topGrp.add("edittext", undefined, "0");
        topField.characters = 6;
        topGrp.add("statictext", undefined, "  Bottom:");
        var bottomField = topGrp.add("edittext", undefined, "0");
        bottomField.characters = 6;
        var leftGrp = cropPanel.add("group");
        leftGrp.add("statictext", undefined, "Left:");
        var leftField = leftGrp.add("edittext", undefined, "0");
        leftField.characters = 6;
        leftGrp.add("statictext", undefined, "  Right:");
        var rightField = leftGrp.add("edittext", undefined, "0");
        rightField.characters = 6;

        cropPanel.add("statictext", undefined, "   (Pixels to remove from each edge)");

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Crop", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };
        outBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) outField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var sourceDir = new Folder(srcField.text);
        var outputDir = new Folder(outField.text);
        if (!sourceDir.exists) { alert("Source not found."); return; }
        if (!outputDir.exists && !outputDir.create()) { alert("Could not create output folder:\n" + outputDir.fsName); return; }

        var cropTop = parseInt(topField.text, 10);
        var cropBottom = parseInt(bottomField.text, 10);
        var cropLeft = parseInt(leftField.text, 10);
        var cropRight = parseInt(rightField.text, 10);

        if (isNaN(cropTop) || isNaN(cropBottom) || isNaN(cropLeft) || isNaN(cropRight) ||
            cropTop < 0 || cropBottom < 0 || cropLeft < 0 || cropRight < 0) {
            alert("Please enter valid crop amounts (0 or greater) for all edges.");
            return;
        }

        var files = getImages(sourceDir);
        var skipped = 0;
        var processed = 0;
        var errors = 0;

        for (var i = 0; i < files.length; i++) {
            var doc = null;
            try {
                doc = app.open(files[i]);
                var w = doc.width.as("px");
                var h = doc.height.as("px");

                if (cropLeft + cropRight >= w || cropTop + cropBottom >= h) {
                    // Crop amounts would leave no image; skip this file.
                    doc.close(SaveOptions.DONOTSAVECHANGES);
                    skipped++;
                    continue;
                }

                doc.crop([
                    UnitValue(cropLeft, "px"),
                    UnitValue(cropTop, "px"),
                    UnitValue(w - cropRight, "px"),
                    UnitValue(h - cropBottom, "px")
                ]);

                doc.flatten();
                var baseName = doc.name.replace(/\.[^.]+$/, "");
                var outFile = uniqueFile(outputDir.fsName, baseName, "jpg");
                var jpgOpts = new JPEGSaveOptions();
                jpgOpts.quality = 10;
                doc.saveAs(outFile, jpgOpts, true);
                doc.close(SaveOptions.DONOTSAVECHANGES);
                doc = null;
                processed++;
            } catch (err) {
                errors++;
                try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
            }
        }

        alert("Cropped " + processed + " images." +
              (skipped > 0 ? "\nSkipped " + skipped + " (crop area too large)." : "") +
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
