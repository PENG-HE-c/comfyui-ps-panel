/*
 * SortLayers.jsx
 * Sorts layers alphabetically, by type, or reverse order.
 * Works on top-level or within a selected group.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    var dlg = new Window("dialog", "Sort Layers");

    var sortPanel = dlg.add("panel", undefined, "Sort Options");
    sortPanel.orientation = "column";
    sortPanel.alignChildren = ["left", "center"];

    var sortGrp = sortPanel.add("group");
    sortGrp.add("statictext", undefined, "Sort by:");
    var sortDrop = sortGrp.add("dropdownlist", undefined, [
        "Name (A-Z)", "Name (Z-A)", "Type (groups first)",
        "Type (layers first)", "Reverse Current Order"
    ]);
    sortDrop.selection = 0;

    var scopeGrp = sortPanel.add("group");
    scopeGrp.add("statictext", undefined, "Scope:");
    var scopeDrop = scopeGrp.add("dropdownlist", undefined, [
        "Top-level layers only",
        "Active group contents",
        "All levels (recursive)"
    ]);
    scopeDrop.selection = 0;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Sort", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var sortMode = sortDrop.selection.index;
    var scopeMode = scopeDrop.selection.index;

    if (scopeMode === 0) {
        sortContainer(doc, sortMode);
    } else if (scopeMode === 1) {
        var activeLayer = doc.activeLayer;
        if (activeLayer.typename === "LayerSet") {
            sortContainer(activeLayer, sortMode);
        } else {
            alert("Active layer is not a group. Select a group first.");
            return;
        }
    } else {
        sortRecursive(doc, sortMode);
    }

    alert("Layers sorted.");

    function sortContainer(container, mode) {
        var layers = [];
        for (var i = 0; i < container.layers.length; i++) {
            // A Background layer can't be moved (throws), so exclude it from the sort.
            var isBg = false;
            try { isBg = (container.layers[i].typename === "ArtLayer" && container.layers[i].isBackgroundLayer); } catch (eBg) {}
            if (isBg) continue;
            layers.push({
                layer: container.layers[i],
                name: container.layers[i].name,
                isGroup: container.layers[i].typename === "LayerSet",
                index: i
            });
        }

        layers.sort(function (a, b) {
            var an = a.name.toLowerCase();
            var bn = b.name.toLowerCase();
            switch (mode) {
                case 0: // A-Z
                    return an < bn ? -1 : (an > bn ? 1 : 0);
                case 1: // Z-A
                    return an > bn ? -1 : (an < bn ? 1 : 0);
                case 2: // Groups first
                    if (a.isGroup !== b.isGroup) return a.isGroup ? -1 : 1;
                    return an < bn ? -1 : (an > bn ? 1 : 0);
                case 3: // Layers first
                    if (a.isGroup !== b.isGroup) return a.isGroup ? 1 : -1;
                    return an < bn ? -1 : (an > bn ? 1 : 0);
                case 4: // Reverse
                    return b.index - a.index;
                default:
                    return 0;
            }
        });

        // Move layers into sorted order. Walking the sorted list from the end and
        // placing each at the beginning leaves the first element on top.
        for (var k = layers.length - 1; k >= 0; k--) {
            try {
                layers[k].layer.move(container, ElementPlacement.PLACEATBEGINNING);
            } catch (eMove) { /* locked/unmovable layer — leave in place */ }
        }
    }

    function sortRecursive(container, mode) {
        for (var i = 0; i < container.layerSets.length; i++) {
            sortRecursive(container.layerSets[i], mode);
        }
        sortContainer(container, mode);
    }
})();
