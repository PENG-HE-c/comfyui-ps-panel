/*
 * RasterizeAllSmartObjects.jsx
 * Rasterizes all smart object layers in the document.
 * Reduces file size and simplifies the layer structure.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var smartLayers = [];
    findSmartObjects(doc, smartLayers);

    if (smartLayers.length === 0) { alert("No Smart Object layers found."); return; }

    var dlg = new Window("dialog", "Rasterize Smart Objects");
    dlg.add("statictext", undefined, "Found " + smartLayers.length + " Smart Object layers.");

    var optPanel = dlg.add("panel", undefined, "Options");
    optPanel.orientation = "column";
    optPanel.alignChildren = ["left", "center"];
    var allRadio = optPanel.add("radiobutton", undefined, "Rasterize ALL Smart Objects");
    var selectedRadio = optPanel.add("radiobutton", undefined, "Rasterize active layer only");
    allRadio.value = true;

    var listPanel = dlg.add("panel", undefined, "Smart Objects Found");
    var listBox = listPanel.add("listbox", [0, 0, 300, 150], []);
    for (var i = 0; i < smartLayers.length; i++) {
        listBox.add("item", smartLayers[i].name);
    }

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Rasterize", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    // Capture the active layer so we can restore it after rasterizing.
    var savedActiveLayer = doc.activeLayer;

    try {
        var count = 0;
        var failed = 0;
        if (allRadio.value) {
            for (var j = 0; j < smartLayers.length; j++) {
                try {
                    smartLayers[j].rasterize(RasterizeType.ENTIRELAYER);
                    count++;
                } catch (e) { failed++; }
            }
        } else {
            // typename check first: reading .kind on a LayerSet throws.
            if (doc.activeLayer.typename === "ArtLayer" && doc.activeLayer.kind === LayerKind.SMARTOBJECT) {
                doc.activeLayer.rasterize(RasterizeType.ENTIRELAYER);
                count = 1;
            } else {
                alert("Active layer is not a Smart Object.");
                return;
            }
        }

        alert("Rasterized " + count + " of " + (allRadio.value ? smartLayers.length : 1) + " Smart Object layers." +
              (failed ? "\nSkipped (locked or unavailable): " + failed : ""));
    } catch (eRun) {
        alert("Error rasterizing Smart Objects: " + eRun.message);
    } finally {
        // Restore the previously active layer (rasterize replaces the layer object).
        try { doc.activeLayer = savedActiveLayer; } catch (eRestore) {}
    }

    function findSmartObjects(container, result) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (lyr.typename === "ArtLayer" && lyr.kind === LayerKind.SMARTOBJECT) {
                result.push(lyr);
            } else if (lyr.typename === "LayerSet") {
                findSmartObjects(lyr, result);
            }
        }
    }
})();
