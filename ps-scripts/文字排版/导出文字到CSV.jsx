/*
 * ExportTextToCSV.jsx
 * Exports all text layer contents, font, size, and color to a CSV file.
 * Useful for content audits and localization prep.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedTypeUnits = app.preferences.typeUnits;

    try {
        app.preferences.typeUnits = TypeUnits.POINTS;

        var saveFile = File.saveDialog("Save text report as", "CSV:*.csv");
        if (!saveFile) return;

        var textLayers = [];
        gatherTextLayers(doc, textLayers, "");

        if (textLayers.length === 0) { alert("No text layers found."); return; }

        var csv = "Layer Name,Path,Contents,Font,Size (pt),Color (hex),Justification,Type,Visible\n";

        for (var i = 0; i < textLayers.length; i++) {
            var info = textLayers[i];
            var lyr = info.layer;
            var ti = lyr.textItem;

            var layerName = escapeCsv(lyr.name);
            var path = escapeCsv(info.path);
            var contents = escapeCsv(ti.contents);
            var font = "N/A";
            var size = "N/A";
            var colorHex = "N/A";
            var justification = "N/A";
            var textType = "N/A";

            try { font = ti.font; } catch (e) { font = "Mixed"; }
            try { size = Math.round(ti.size.as("pt")); } catch (e) { size = "Mixed"; }
            try {
                var c = ti.color;
                colorHex = rgbToHex(Math.round(c.rgb.red), Math.round(c.rgb.green), Math.round(c.rgb.blue));
            } catch (e) { colorHex = "Mixed"; }
            try { justification = ti.justification.toString().replace("Justification.", ""); } catch (e) {}
            try { textType = ti.kind.toString().replace("TextType.", ""); } catch (e) {}

            csv += layerName + "," + path + "," + contents + "," +
                   escapeCsv(font) + "," + size + "," + colorHex + "," +
                   justification + "," + textType + "," + lyr.visible + "\n";
        }

        // encoding must be set BEFORE open; File.open returns false on failure, no throw.
        saveFile.encoding = "UTF-8";
        if (!saveFile.open("w")) {
            alert("Could not write file:\n" + saveFile.fsName);
            return;
        }
        saveFile.write(csv);
        saveFile.close();

        alert("Exported " + textLayers.length + " text layers to:\n" + saveFile.fsName);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.typeUnits = savedTypeUnits;
    }

    function gatherTextLayers(container, result, pathPrefix) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (lyr.typename === "ArtLayer" && lyr.kind === LayerKind.TEXT) {
                result.push({ layer: lyr, path: pathPrefix });
            } else if (lyr.typename === "LayerSet") {
                gatherTextLayers(lyr, result, pathPrefix + lyr.name + "/");
            }
        }
    }

    function escapeCsv(str) {
        if (!str) return '""';
        str = str.toString().replace(/"/g, '""');
        str = str.replace(/[\r\n]+/g, " ");
        return '"' + str + '"';
    }

    function rgbToHex(r, g, b) {
        return "#" + toHex(r) + toHex(g) + toHex(b);
    }

    function toHex(n) {
        var hex = n.toString(16).toUpperCase();
        return hex.length === 1 ? "0" + hex : hex;
    }
})();
