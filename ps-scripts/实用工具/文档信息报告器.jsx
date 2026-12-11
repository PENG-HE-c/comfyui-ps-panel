/*
 * DocumentInfoReporter.jsx
 * Displays comprehensive information about the current document:
 * dimensions, resolution, color mode, layers, memory usage.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var totalLayers = countAllLayers(doc);
        var textLayerCount = 0;
        var smartObjectCount = 0;
        var groupCount = 0;
        countLayerTypes(doc);

        var widthPx = Math.round(doc.width.as("px"));
        var heightPx = Math.round(doc.height.as("px"));

        // UnitValue.as("in")/.as("cm") convert regardless of the current ruler units,
        // so there is no need to flip rulerUnits to INCHES then CM.
        var widthIn = doc.width.as("in").toFixed(2);
        var heightIn = doc.height.as("in").toFixed(2);

        var widthCm = doc.width.as("cm").toFixed(2);
        var heightCm = doc.height.as("cm").toFixed(2);

        var modeName = getModeName(doc.mode);
        var bitDepth = getBitDepth(doc.bitsPerChannel);
        var megapixels = (widthPx * heightPx / 1000000).toFixed(2);

        var report = "=== DOCUMENT INFO ===\n\n";
        report += "File: " + doc.name + "\n";
        var docPath = "Not saved";
        try { docPath = doc.path.fsName; } catch (ePath) {} // doc.path throws on an unsaved document
        report += "Path: " + docPath + "\n\n";

        report += "--- DIMENSIONS ---\n";
        report += "Pixels: " + widthPx + " x " + heightPx + " (" + megapixels + " MP)\n";
        report += "Inches: " + widthIn + " x " + heightIn + "\n";
        report += "Centimeters: " + widthCm + " x " + heightCm + "\n";
        report += "Resolution: " + Math.round(doc.resolution) + " ppi\n\n";

        report += "--- COLOR ---\n";
        report += "Mode: " + modeName + "\n";
        report += "Bit Depth: " + bitDepth + "\n";
        report += "Color Profile: " + (doc.colorProfileName || "None") + "\n";
        report += "Channels: " + doc.channels.length + "\n\n";

        report += "--- LAYERS ---\n";
        report += "Total Layers: " + totalLayers + "\n";
        report += "Groups: " + groupCount + "\n";
        report += "Text Layers: " + textLayerCount + "\n";
        report += "Smart Objects: " + smartObjectCount + "\n";
        report += "Paths: " + doc.pathItems.length + "\n";
        report += "Guides: " + doc.guides.length + "\n\n";

        // doc.saved can throw on some documents (e.g. never saved) — report "n/a".
        var savedState = "n/a";
        try { savedState = String(doc.saved); } catch (eS) {}

        report += "--- STATUS ---\n";
        report += "Saved: " + savedState + "\n";
        report += "Photoshop Version: " + app.version + "\n";

        var dlg = new Window("dialog", "Document Info");
        dlg.add("edittext", [0, 0, 400, 380], report, { multiline: true, readonly: true });
        var btnGrp = dlg.add("group");
        var saveBtn = btnGrp.add("button", undefined, "Save to File...");
        btnGrp.add("button", undefined, "Close", { name: "cancel" });

        saveBtn.onClick = function () {
            // Previously this added/removed a text layer (dirtying the document) and
            // copied nothing. Write the report to a text file instead.
            var f = File.saveDialog("Save document info", "Text:*.txt");
            if (!f) return;
            if (!/\.txt$/i.test(f.name)) f = new File(f.fsName + ".txt");
            f.encoding = "UTF-8";
            // File.open returns false on failure (read-only folder, invalid path), no throw.
            if (!f.open("w")) { alert("Could not write file:\n" + f.fsName); return; }
            f.write(report);
            f.close();
            alert("Saved to:\n" + f.fsName);
        };

        dlg.show();

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }

    function countAllLayers(container) {
        var count = 0;
        for (var i = 0; i < container.layers.length; i++) {
            count++;
            if (container.layers[i].typename === "LayerSet") {
                count += countAllLayers(container.layers[i]);
            }
        }
        return count;
    }

    function countLayerTypes(container) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (lyr.typename === "LayerSet") {
                groupCount++;
                countLayerTypes(lyr);
            } else if (lyr.kind === LayerKind.TEXT) {
                textLayerCount++;
            } else if (lyr.kind === LayerKind.SMARTOBJECT) {
                smartObjectCount++;
            }
        }
    }

    function getModeName(mode) {
        switch (mode) {
            case DocumentMode.RGB: return "RGB Color";
            case DocumentMode.CMYK: return "CMYK Color";
            case DocumentMode.GRAYSCALE: return "Grayscale";
            case DocumentMode.LAB: return "Lab Color";
            case DocumentMode.BITMAP: return "Bitmap";
            case DocumentMode.INDEXEDCOLOR: return "Indexed Color";
            default: return "Unknown";
        }
    }

    function getBitDepth(bits) {
        switch (bits) {
            case BitsPerChannelType.EIGHT: return "8-bit";
            case BitsPerChannelType.SIXTEEN: return "16-bit";
            case BitsPerChannelType.THIRTYTWO: return "32-bit";
            default: return "Unknown";
        }
    }
})();
