/*
 * TextStyleReport.jsx
 * Generates a report of all fonts, sizes, and colors used across text layers.
 * Helps identify inconsistencies in design.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedTypeUnits = app.preferences.typeUnits;

    try {
        app.preferences.typeUnits = TypeUnits.POINTS;

        var fonts = {};
        var sizes = {};
        var colors = {};
        var totalText = 0;

        analyzeTextLayers(doc, fonts, sizes, colors);

        for (var f in fonts) totalText += fonts[f];

        var report = "=== TEXT STYLE REPORT ===\n";
        report += "Document: " + doc.name + "\n";
        report += "Total text layers: " + totalText + "\n\n";

        report += "--- FONTS USED ---\n";
        var fontList = sortByCount(fonts);
        for (var i = 0; i < fontList.length; i++) {
            report += "  " + fontList[i].name + " (" + fontList[i].count + " layers)\n";
        }

        report += "\n--- SIZES USED ---\n";
        var sizeList = sortByCount(sizes);
        for (var j = 0; j < sizeList.length; j++) {
            report += "  " + sizeList[j].name + " (" + sizeList[j].count + " layers)\n";
        }

        report += "\n--- COLORS USED ---\n";
        var colorList = sortByCount(colors);
        for (var k = 0; k < colorList.length; k++) {
            report += "  " + colorList[k].name + " (" + colorList[k].count + " layers)\n";
        }

        // Show report
        var reportDlg = new Window("dialog", "Text Style Report");
        var reportArea = reportDlg.add("edittext", [0, 0, 450, 400], report, { multiline: true, readonly: true });
        var btnGrp = reportDlg.add("group");
        var saveBtn = btnGrp.add("button", undefined, "Save Report");
        btnGrp.add("button", undefined, "Close", { name: "cancel" });

        saveBtn.onClick = function () {
            var saveFile = File.saveDialog("Save report", "Text:*.txt");
            if (saveFile) {
                // encoding must be set BEFORE open; File.open returns false on failure, no throw.
                saveFile.encoding = "UTF-8";
                if (!saveFile.open("w")) {
                    alert("Could not write file:\n" + saveFile.fsName);
                    return;
                }
                saveFile.write(report);
                saveFile.close();
                alert("Report saved to: " + saveFile.fsName);
            }
        };

        reportDlg.show();

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.typeUnits = savedTypeUnits;
    }

    function analyzeTextLayers(container, fonts, sizes, colors) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (lyr.typename === "ArtLayer" && lyr.kind === LayerKind.TEXT) {
                try {
                    var fontName = lyr.textItem.font;
                    fonts[fontName] = (fonts[fontName] || 0) + 1;
                } catch (e) { fonts["Mixed/Unknown"] = (fonts["Mixed/Unknown"] || 0) + 1; }

                try {
                    var sizeVal = Math.round(lyr.textItem.size.as("pt")) + "pt";
                    sizes[sizeVal] = (sizes[sizeVal] || 0) + 1;
                } catch (e) { sizes["Mixed"] = (sizes["Mixed"] || 0) + 1; }

                try {
                    var c = lyr.textItem.color;
                    var hex = rgbToHex(Math.round(c.rgb.red), Math.round(c.rgb.green), Math.round(c.rgb.blue));
                    colors[hex] = (colors[hex] || 0) + 1;
                } catch (e) { colors["Mixed"] = (colors["Mixed"] || 0) + 1; }
            } else if (lyr.typename === "LayerSet") {
                analyzeTextLayers(lyr, fonts, sizes, colors);
            }
        }
    }

    function sortByCount(obj) {
        var arr = [];
        for (var key in obj) arr.push({ name: key, count: obj[key] });
        arr.sort(function (a, b) { return b.count - a.count; });
        return arr;
    }

    function rgbToHex(r, g, b) {
        return "#" + toHex(r) + toHex(g) + toHex(b);
    }

    function toHex(n) {
        var hex = n.toString(16).toUpperCase();
        return hex.length === 1 ? "0" + hex : hex;
    }
})();
