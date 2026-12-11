/*
 * BatchAddBorder.jsx
 * Adds a colored border or frame around all images in a folder.
 * Supports uniform and asymmetric border widths.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;
    var savedBg = app.backgroundColor;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Batch Add Border");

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

        var borderPanel = dlg.add("panel", undefined, "Border Settings");
        borderPanel.orientation = "column";
        borderPanel.alignChildren = ["left", "center"];

        var uniformChk = borderPanel.add("checkbox", undefined, "Uniform border width");
        uniformChk.value = true;

        var uniformGrp = borderPanel.add("group");
        uniformGrp.add("statictext", undefined, "Width (px):");
        var uniformField = uniformGrp.add("edittext", undefined, "20");
        uniformField.characters = 6;

        var customGrp = borderPanel.add("group");
        customGrp.orientation = "column";
        customGrp.alignChildren = ["left", "center"];
        var topGrp = customGrp.add("group");
        topGrp.add("statictext", undefined, "Top:");
        var topField = topGrp.add("edittext", undefined, "20");
        topField.characters = 6;
        var bottomGrp2 = customGrp.add("group");
        bottomGrp2.add("statictext", undefined, "Bottom:");
        var bottomField = bottomGrp2.add("edittext", undefined, "20");
        bottomField.characters = 6;
        var leftGrp = customGrp.add("group");
        leftGrp.add("statictext", undefined, "Left:");
        var leftField = leftGrp.add("edittext", undefined, "20");
        leftField.characters = 6;
        var rightGrp = customGrp.add("group");
        rightGrp.add("statictext", undefined, "Right:");
        var rightField = rightGrp.add("edittext", undefined, "20");
        rightField.characters = 6;
        customGrp.enabled = false;

        var colorGrp = borderPanel.add("group");
        colorGrp.add("statictext", undefined, "Color:");
        var colorDrop = colorGrp.add("dropdownlist", undefined, [
            "White", "Black", "Gray (50%)", "Custom RGB"
        ]);
        colorDrop.selection = 0;

        var rgbGrp = borderPanel.add("group");
        rgbGrp.add("statictext", undefined, "R:");
        var rField = rgbGrp.add("edittext", undefined, "255");
        rField.characters = 4;
        rgbGrp.add("statictext", undefined, "G:");
        var gField = rgbGrp.add("edittext", undefined, "255");
        gField.characters = 4;
        rgbGrp.add("statictext", undefined, "B:");
        var bField = rgbGrp.add("edittext", undefined, "255");
        bField.characters = 4;
        rgbGrp.enabled = false;

        uniformChk.onClick = function () {
            uniformGrp.enabled = uniformChk.value;
            customGrp.enabled = !uniformChk.value;
        };

        colorDrop.onChange = function () {
            rgbGrp.enabled = (colorDrop.selection.index === 3);
        };

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Apply", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };
        outBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) outField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var sourceDir = new Folder(srcField.text);
        var outputDir = new Folder(outField.text);
        if (!sourceDir.exists) { alert("Source folder not found."); return; }
        if (!outputDir.exists && !outputDir.create()) { alert("Could not create output folder:\n" + outputDir.fsName); return; }

        var borderTop, borderBottom, borderLeft, borderRight;
        if (uniformChk.value) {
            var bw = parseInt(uniformField.text, 10);
            if (isNaN(bw) || bw <= 0) {
                alert("Please enter a valid border width greater than 0.");
                return;
            }
            borderTop = borderBottom = borderLeft = borderRight = bw;
        } else {
            borderTop = parseInt(topField.text, 10);
            borderBottom = parseInt(bottomField.text, 10);
            borderLeft = parseInt(leftField.text, 10);
            borderRight = parseInt(rightField.text, 10);
            if (isNaN(borderTop) || borderTop < 0 ||
                isNaN(borderBottom) || borderBottom < 0 ||
                isNaN(borderLeft) || borderLeft < 0 ||
                isNaN(borderRight) || borderRight < 0) {
                alert("Please enter valid border widths (0 or greater) for all sides.");
                return;
            }
            if (borderTop + borderBottom + borderLeft + borderRight <= 0) {
                alert("At least one border side must be greater than 0.");
                return;
            }
        }

        var borderColor = new SolidColor();
        switch (colorDrop.selection.index) {
            case 0: borderColor.rgb.red = 255; borderColor.rgb.green = 255; borderColor.rgb.blue = 255; break;
            case 1: borderColor.rgb.red = 0; borderColor.rgb.green = 0; borderColor.rgb.blue = 0; break;
            case 2: borderColor.rgb.red = 128; borderColor.rgb.green = 128; borderColor.rgb.blue = 128; break;
            case 3:
                borderColor.rgb.red = clampByte(rField.text);
                borderColor.rgb.green = clampByte(gField.text);
                borderColor.rgb.blue = clampByte(bField.text);
                break;
        }

        var imageFiles = getImages(sourceDir);
        var processed = 0;
        var errors = 0;

        for (var i = 0; i < imageFiles.length; i++) {
            var doc = null;
            try {
                doc = app.open(imageFiles[i]);
                doc.flatten();

                var newW = doc.width.as("px") + borderLeft + borderRight;
                var newH = doc.height.as("px") + borderTop + borderBottom;

                app.backgroundColor = borderColor;
                doc.resizeCanvas(UnitValue(newW, "px"), UnitValue(newH, "px"), AnchorPosition.MIDDLECENTER);

                var savePath = new File(outputDir.fsName + "/" + doc.name.replace(/\.[^.]+$/, "") + ".jpg");
                var jpgOpts = new JPEGSaveOptions();
                jpgOpts.quality = 10;
                doc.saveAs(savePath, jpgOpts, true);
                doc.close(SaveOptions.DONOTSAVECHANGES);
                doc = null;
                processed++;
            } catch (err) {
                errors++;
                try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
            }
        }

        alert("Added borders to " + processed + " images." +
              (errors > 0 ? "\n" + errors + " failed." : ""));

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
        app.backgroundColor = savedBg;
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

    function clampByte(text) {
        var v = parseInt(text, 10);
        if (isNaN(v)) v = 0;
        v = Math.round(v);
        if (v < 0) v = 0;
        if (v > 255) v = 255;
        return v;
    }
})();
