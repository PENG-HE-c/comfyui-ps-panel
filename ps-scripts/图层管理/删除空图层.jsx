/*
 * DeleteEmptyLayers.jsx
 * Finds and removes empty layers and empty groups from the document.
 * Helps clean up complex PSD files.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var dlg = new Window("dialog", "Delete Empty Layers");
        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];

        var emptyLayers = optPanel.add("checkbox", undefined, "Delete empty pixel layers");
        emptyLayers.value = true;
        var emptyGroups = optPanel.add("checkbox", undefined, "Delete empty groups");
        emptyGroups.value = true;
        var hiddenLayers = optPanel.add("checkbox", undefined, "Delete all hidden layers");
        hiddenLayers.value = false;

        var previewBtn = optPanel.add("button", undefined, "Preview (count empty layers)");

        var statusText = dlg.add("statictext", undefined, "");
        statusText.characters = 40;

        previewBtn.onClick = function () {
            var empties = findEmptyLayers(doc, emptyLayers.value, emptyGroups.value, hiddenLayers.value);
            statusText.text = "Found " + empties.length + " layers to delete.";
        };

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Delete", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var totalDeleted = 0;
        var foundAny = false;
        var guard = 0;
        var deletedThisPass;

        // Deleting a group's children can empty the group itself, so rescan
        // until nothing more is removed (only when deleting empty groups).
        do {
            deletedThisPass = 0;
            var layersToDelete = findEmptyLayers(doc, emptyLayers.value, emptyGroups.value, hiddenLayers.value);
            if (layersToDelete.length > 0) foundAny = true;

            // Delete from bottom to top to avoid index shifting
            for (var i = layersToDelete.length - 1; i >= 0; i--) {
                try {
                    layersToDelete[i].remove();
                    deletedThisPass++;
                } catch (err) {
                    // Can't delete last remaining layer
                }
            }
            totalDeleted += deletedThisPass;
        } while (emptyGroups.value && deletedThisPass > 0 && guard++ < 10);

        if (!foundAny) {
            alert("No empty layers found.");
            return;
        }

        alert("Deleted " + totalDeleted + " layers.");

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }

    function findEmptyLayers(container, checkEmpty, checkGroups, checkHidden) {
        var result = [];
        scanForEmpties(container, result, checkEmpty, checkGroups, checkHidden);
        return result;
    }

    function scanForEmpties(container, result, checkEmpty, checkGroups, checkHidden) {
        for (var i = container.layers.length - 1; i >= 0; i--) {
            var lyr = container.layers[i];

            if (lyr.typename === "LayerSet") {
                // A hidden group is deleted whole — no need to scan inside it.
                if (checkHidden && !lyr.visible) {
                    result.push(lyr);
                    continue;
                }
                // Recurse first
                scanForEmpties(lyr, result, checkEmpty, checkGroups, checkHidden);
                // Check if group is now empty
                if (checkGroups && lyr.layers.length === 0) {
                    result.push(lyr);
                }
            } else {
                if (checkHidden && !lyr.visible) {
                    result.push(lyr);
                } else if (checkEmpty && isLayerEmpty(lyr)) {
                    result.push(lyr);
                }
            }
        }
    }

    function isLayerEmpty(layer) {
        if (layer.kind !== LayerKind.NORMAL) return false;
        try {
            var bounds = layer.bounds;
            var width = bounds[2].as("px") - bounds[0].as("px");
            var height = bounds[3].as("px") - bounds[1].as("px");
            return (width === 0 && height === 0);
        } catch (e) {
            return false;
        }
    }
})();
