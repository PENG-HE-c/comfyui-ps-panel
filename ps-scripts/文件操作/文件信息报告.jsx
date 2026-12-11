/*
 * FileInfoReport.jsx
 * Generates a CSV report of all image files in a folder with dimensions,
 * color mode, bit depth, resolution, and file size.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var sourceFolder = Folder.selectDialog("Select folder to analyze");
        if (!sourceFolder) return;

        var imageFiles = getImages(sourceFolder);
        if (imageFiles.length === 0) { alert("No image files found."); return; }

        var reportFile = File.saveDialog("Save report as", "CSV:*.csv");
        if (!reportFile) return;

        var csv = "Filename,Width (px),Height (px),Resolution (ppi),Color Mode,Bit Depth,Layers,File Size (KB),Color Profile\n";
        var count = 0;

        for (var i = 0; i < imageFiles.length; i++) {
            try {
                var doc = app.open(imageFiles[i]);
                var fileName = doc.name;
                var widthPx = Math.round(doc.width.as("px"));
                var heightPx = Math.round(doc.height.as("px"));
                var resolution = Math.round(doc.resolution);
                var colorMode = getModeName(doc.mode);
                var bitDepth = getBitDepthName(doc.bitsPerChannel);
                var layerCount = countAllLayers(doc);
                var fileSize = Math.round(imageFiles[i].length / 1024);
                var profile = doc.colorProfileName || "None";

                csv += '"' + fileName + '",' + widthPx + "," + heightPx + "," +
                       resolution + ',"' + colorMode + '","' + bitDepth + '",' +
                       layerCount + "," + fileSize + ',"' + profile + '"\n';

                doc.close(SaveOptions.DONOTSAVECHANGES);
                count++;
            } catch (err) {
                csv += '"' + imageFiles[i].name + '",ERROR,,,,,,,\n';
            }
        }

        // Encoding must be set before open; File.open returns false on failure, no throw.
        reportFile.encoding = "UTF-8";
        if (!reportFile.open("w")) { alert("Could not write file:\n" + reportFile.fsName); return; }
        reportFile.write(csv);
        reportFile.close();

        alert("Report generated for " + count + " files.\nSaved to: " + reportFile.fsName);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function getImages(folder) {
        var items = folder.getFiles();
        var result = [];
        var pattern = /\.(jpe?g|png|tiff?|psd|bmp|gif)$/i;
        for (var i = 0; i < items.length; i++) {
            if (items[i] instanceof File && pattern.test(items[i].name)) result.push(items[i]);
        }
        return result;
    }

    function getModeName(mode) {
        switch (mode) {
            case DocumentMode.RGB: return "RGB";
            case DocumentMode.CMYK: return "CMYK";
            case DocumentMode.GRAYSCALE: return "Grayscale";
            case DocumentMode.LAB: return "Lab";
            case DocumentMode.BITMAP: return "Bitmap";
            case DocumentMode.INDEXEDCOLOR: return "Indexed Color";
            case DocumentMode.MULTICHANNEL: return "Multichannel";
            case DocumentMode.DUOTONE: return "Duotone";
            default: return "Unknown";
        }
    }

    function getBitDepthName(bits) {
        switch (bits) {
            case BitsPerChannelType.EIGHT: return "8-bit";
            case BitsPerChannelType.SIXTEEN: return "16-bit";
            case BitsPerChannelType.THIRTYTWO: return "32-bit";
            case BitsPerChannelType.ONE: return "1-bit";
            default: return "Unknown";
        }
    }

    function countAllLayers(doc) {
        var total = 0;
        for (var i = 0; i < doc.artLayers.length; i++) total++;
        for (var j = 0; j < doc.layerSets.length; j++) {
            total += 1 + countLayersInSet(doc.layerSets[j]);
        }
        return total;
    }

    function countLayersInSet(layerSet) {
        var total = layerSet.artLayers.length;
        for (var i = 0; i < layerSet.layerSets.length; i++) {
            total += 1 + countLayersInSet(layerSet.layerSets[i]);
        }
        return total;
    }
})();
