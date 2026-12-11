/*
 * SmartObjectReport.jsx
 * Lists all Smart Objects in the document with their properties:
 * dimensions, position, opacity, blend mode, and visibility.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var smartLayers = [];
        findSmartObjects(doc, smartLayers, "");

        if (smartLayers.length === 0) { alert("No Smart Objects found."); return; }

        var report = "=== SMART OBJECT REPORT ===\n";
        report += "Document: " + doc.name + "\n";
        report += "Total Smart Objects: " + smartLayers.length + "\n\n";

        for (var i = 0; i < smartLayers.length; i++) {
            var info = smartLayers[i];
            var lyr = info.layer;
            var bounds = lyr.bounds;
            var w = Math.round(bounds[2].as("px") - bounds[0].as("px"));
            var h = Math.round(bounds[3].as("px") - bounds[1].as("px"));
            var x = Math.round(bounds[0].as("px"));
            var y = Math.round(bounds[1].as("px"));

            report += (i + 1) + ". " + lyr.name + "\n";
            report += "   Path: " + info.path + "\n";
            report += "   Size: " + w + " x " + h + " px\n";
            report += "   Position: (" + x + ", " + y + ")\n";
            report += "   Opacity: " + Math.round(lyr.opacity) + "%\n";
            report += "   Blend Mode: " + lyr.blendMode.toString().replace("BlendMode.", "") + "\n";
            report += "   Visible: " + lyr.visible + "\n\n";
        }

        var reportDlg = new Window("dialog", "Smart Object Report");
        reportDlg.add("edittext", [0, 0, 450, 400], report, { multiline: true, readonly: true });
        var btnGrp = reportDlg.add("group");
        var saveBtn = btnGrp.add("button", undefined, "Save");
        btnGrp.add("button", undefined, "Close", { name: "cancel" });

        saveBtn.onClick = function () {
            var f = File.saveDialog("Save report", "Text:*.txt");
            if (f) {
                f.encoding = "UTF-8";
                if (f.open("w")) {
                    f.write(report);
                    f.close();
                    alert("Saved.");
                } else {
                    alert("Could not open file for writing:\n" + f.error);
                }
            }
        };

        reportDlg.show();

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }

    function findSmartObjects(container, result, pathPrefix) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (lyr.typename === "ArtLayer" && lyr.kind === LayerKind.SMARTOBJECT) {
                result.push({ layer: lyr, path: pathPrefix });
            } else if (lyr.typename === "LayerSet") {
                findSmartObjects(lyr, result, pathPrefix + lyr.name + "/");
            }
        }
    }
})();
