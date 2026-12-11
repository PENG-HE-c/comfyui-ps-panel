/*
 * IconSetGenerator.jsx
 * Generates a complete set of app icons from a source image.
 * Supports iOS, Android, and Web favicon sizes.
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

        var dlg = new Window("dialog", "Icon Set Generator");

        var destPanel = dlg.add("panel", undefined, "Output Folder");
        destPanel.orientation = "row";
        var destField = destPanel.add("edittext", undefined, (function () { try { return doc.path.fsName; } catch (e) { return Folder.desktop.fsName; } })());
        destField.characters = 35;
        var destBtn = destPanel.add("button", undefined, "...");

        var platformPanel = dlg.add("panel", undefined, "Platforms");
        platformPanel.orientation = "column";
        platformPanel.alignChildren = ["left", "center"];
        var iosChk = platformPanel.add("checkbox", undefined, "iOS (20-1024px, PNG)");
        iosChk.value = true;
        var androidChk = platformPanel.add("checkbox", undefined, "Android (48-512px, PNG)");
        androidChk.value = true;
        var webChk = platformPanel.add("checkbox", undefined, "Web Favicons (16-512px, PNG)");
        webChk.value = true;
        var macChk = platformPanel.add("checkbox", undefined, "macOS (16-1024px, PNG)");
        macChk.value = false;
        var winChk = platformPanel.add("checkbox", undefined, "Windows Tiles (70-310px, PNG)");
        winChk.value = false;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Generate", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        destBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) destField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var outputDir = new Folder(destField.text);
        if (!outputDir.exists) outputDir.create();

        // Icons are square; warn if the source isn't so the user knows the
        // output will be stretched. Also expose the source's largest dimension
        // so we can skip upscaling beyond it.
        var srcW = doc.width.as("px");
        var srcH = doc.height.as("px");
        var srcMax = Math.max(srcW, srcH);
        if (Math.round(srcW) !== Math.round(srcH)) {
            if (!confirm("The source document is not square (" + Math.round(srcW) + " x " +
                Math.round(srcH) + " px). Icons will be stretched to fit square sizes.\n\nContinue anyway?")) {
                return;
            }
        }

        var skipped = 0;
        var totalExported = 0;

        if (iosChk.value) {
            var iosDir = new Folder(outputDir.fsName + "/iOS");
            if (!iosDir.exists) iosDir.create();
            var iosSizes = [
                { size: 20, name: "Icon-20" },
                { size: 29, name: "Icon-29" },
                { size: 40, name: "Icon-40" },
                { size: 58, name: "Icon-29@2x" },
                { size: 60, name: "Icon-20@3x" },
                { size: 76, name: "Icon-76" },
                { size: 80, name: "Icon-40@2x" },
                { size: 87, name: "Icon-29@3x" },
                { size: 120, name: "Icon-60@2x" },
                { size: 152, name: "Icon-76@2x" },
                { size: 167, name: "Icon-83.5@2x" },
                { size: 180, name: "Icon-60@3x" },
                { size: 1024, name: "Icon-1024" }
            ];
            totalExported += exportSizes(doc, iosDir, iosSizes);
        }

        if (androidChk.value) {
            var androidDir = new Folder(outputDir.fsName + "/Android");
            if (!androidDir.exists) androidDir.create();
            var androidSizes = [
                { size: 48, name: "ic_launcher_mdpi" },
                { size: 72, name: "ic_launcher_hdpi" },
                { size: 96, name: "ic_launcher_xhdpi" },
                { size: 144, name: "ic_launcher_xxhdpi" },
                { size: 192, name: "ic_launcher_xxxhdpi" },
                { size: 512, name: "ic_launcher_playstore" }
            ];
            totalExported += exportSizes(doc, androidDir, androidSizes);
        }

        if (webChk.value) {
            var webDir = new Folder(outputDir.fsName + "/Web");
            if (!webDir.exists) webDir.create();
            var webSizes = [
                { size: 16, name: "favicon-16" },
                { size: 32, name: "favicon-32" },
                { size: 48, name: "favicon-48" },
                { size: 64, name: "favicon-64" },
                { size: 128, name: "favicon-128" },
                { size: 180, name: "apple-touch-icon" },
                { size: 192, name: "icon-192" },
                { size: 512, name: "icon-512" }
            ];
            totalExported += exportSizes(doc, webDir, webSizes);
        }

        if (macChk.value) {
            var macDir = new Folder(outputDir.fsName + "/macOS");
            if (!macDir.exists) macDir.create();
            var macSizes = [
                { size: 16, name: "icon_16" },
                { size: 32, name: "icon_32" },
                { size: 64, name: "icon_64" },
                { size: 128, name: "icon_128" },
                { size: 256, name: "icon_256" },
                { size: 512, name: "icon_512" },
                { size: 1024, name: "icon_1024" }
            ];
            totalExported += exportSizes(doc, macDir, macSizes);
        }

        if (winChk.value) {
            var winDir = new Folder(outputDir.fsName + "/Windows");
            if (!winDir.exists) winDir.create();
            var winSizes = [
                { size: 70, name: "SmallTile" },
                { size: 150, name: "MediumTile" },
                { size: 310, name: "LargeTile" },
                { size: 44, name: "AppIcon" },
                { size: 50, name: "StoreLogo" }
            ];
            totalExported += exportSizes(doc, winDir, winSizes);
        }

        alert("Generated " + totalExported + " icon files." +
            (skipped > 0 ? "\nSkipped " + skipped + " size(s) larger than the source (" + Math.round(srcMax) + " px)." : ""));

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function exportSizes(srcDoc, folder, sizes) {
        var count = 0;
        for (var i = 0; i < sizes.length; i++) {
            // Skip sizes larger than the source rather than upscaling (which
            // produces a blurry icon). srcMax is the source's largest dimension.
            if (sizes[i].size > srcMax) {
                skipped++;
                continue;
            }
            // No flatten here — flatten() fills transparency with white; PNG
            // saveAs composites the layers itself and preserves the alpha.
            var tempDoc = srcDoc.duplicate(sizes[i].name);
            tempDoc.resizeImage(
                UnitValue(sizes[i].size, "px"),
                UnitValue(sizes[i].size, "px"),
                72, ResampleMethod.BICUBICAUTOMATIC
            );

            var outFile = new File(folder.fsName + "/" + sizes[i].name + ".png");
            var pngOpts = new PNGSaveOptions();
            pngOpts.compression = 9;
            pngOpts.interlaced = false;
            tempDoc.saveAs(outFile, pngOpts, true);
            tempDoc.close(SaveOptions.DONOTSAVECHANGES);
            count++;
        }
        return count;
    }
})();
