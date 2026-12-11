/*
 * LayerVisibilityManager.jsx
 * Manage layer visibility with presets: show/hide by type, name pattern,
 * or save/restore visibility states.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    var dlg = new Window("dialog", "Layer Visibility Manager");

    var actionPanel = dlg.add("panel", undefined, "Action");
    actionPanel.orientation = "column";
    actionPanel.alignChildren = ["left", "center"];

    var actionDrop = actionPanel.add("dropdownlist", undefined, [
        "Show All Layers",
        "Hide All Layers",
        "Show Only Text Layers",
        "Show Only Normal Layers",
        "Show Only Smart Objects",
        "Show Only Adjustment Layers",
        "Toggle All Visibility",
        "Isolate Active Layer",
        "Show Layers by Name Pattern",
        "Hide Layers by Name Pattern"
    ]);
    actionDrop.selection = 0;

    var patternGrp = dlg.add("group");
    patternGrp.add("statictext", undefined, "Name pattern:");
    var patternField = patternGrp.add("edittext", undefined, "");
    patternField.characters = 25;
    patternGrp.visible = false;

    actionDrop.onChange = function () {
        patternGrp.visible = (actionDrop.selection.index >= 8);
    };

    var includeNested = dlg.add("checkbox", undefined, "Include layers inside groups");
    includeNested.value = true;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Apply", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var action = actionDrop.selection.index;
    var pattern = patternField.text.toLowerCase();
    var nested = includeNested.value;

    // A blank pattern would match every layer — require one for pattern actions.
    if (action >= 8 && patternField.text.replace(/^\s+|\s+$/g, "") === "") {
        alert("Enter a name pattern.");
        return;
    }

    var allLayers = [];
    gatherAllLayers(doc, allLayers, nested);

    switch (action) {
        case 0: // Show all
            setAllVisibility(allLayers, true);
            break;
        case 1: // Hide all
            setAllVisibility(allLayers, false);
            break;
        case 2: // Text only
            showByKind(allLayers, LayerKind.TEXT);
            break;
        case 3: // Normal only
            showByKind(allLayers, LayerKind.NORMAL);
            break;
        case 4: // Smart Objects only
            showByKind(allLayers, LayerKind.SMARTOBJECT);
            break;
        case 5: // Adjustment only
            showAdjustmentLayers(allLayers);
            break;
        case 6: // Toggle all
            for (var t = 0; t < allLayers.length; t++) {
                allLayers[t].visible = !allLayers[t].visible;
            }
            break;
        case 7: // Isolate active
            var active = doc.activeLayer;
            setAllVisibility(allLayers, false);
            active.visible = true;
            // Also show parent groups
            showParentGroups(active);
            break;
        case 8: // Show by pattern
            for (var s = 0; s < allLayers.length; s++) {
                if (allLayers[s].name.toLowerCase().indexOf(pattern) !== -1) {
                    allLayers[s].visible = true;
                }
            }
            break;
        case 9: // Hide by pattern
            for (var h = 0; h < allLayers.length; h++) {
                if (allLayers[h].name.toLowerCase().indexOf(pattern) !== -1) {
                    allLayers[h].visible = false;
                }
            }
            break;
    }

    function gatherAllLayers(container, result, includeNested) {
        for (var i = 0; i < container.layers.length; i++) {
            result.push(container.layers[i]);
            if (includeNested && container.layers[i].typename === "LayerSet") {
                gatherAllLayers(container.layers[i], result, true);
            }
        }
    }

    function setAllVisibility(layers, visible) {
        for (var i = 0; i < layers.length; i++) {
            layers[i].visible = visible;
        }
    }

    function showByKind(layers, kind) {
        // First pass: hide everything (art layers and groups). Second pass: show
        // matches and re-show their parent groups so nested matches are visible.
        for (var i = 0; i < layers.length; i++) {
            layers[i].visible = false;
        }
        for (var m = 0; m < layers.length; m++) {
            if (layers[m].typename === "ArtLayer" && layers[m].kind === kind) {
                layers[m].visible = true;
                showParentGroups(layers[m]);
            }
        }
    }

    function showAdjustmentLayers(layers) {
        var adjKinds = [
            LayerKind.LEVELS, LayerKind.CURVES, LayerKind.COLORBALANCE,
            LayerKind.BRIGHTNESSCONTRAST, LayerKind.HUESATURATION,
            LayerKind.SELECTIVECOLOR, LayerKind.CHANNELMIXER,
            LayerKind.GRADIENTMAP, LayerKind.INVERSION,
            LayerKind.THRESHOLD, LayerKind.POSTERIZE, LayerKind.PHOTOFILTER,
            LayerKind.EXPOSURE, LayerKind.VIBRANCE, LayerKind.COLORLOOKUP,
            LayerKind.BLACKANDWHITE
        ];
        // First pass: hide everything (art layers and groups). Second pass: show
        // matches and re-show their parent groups so nested matches are visible.
        for (var i = 0; i < layers.length; i++) {
            layers[i].visible = false;
        }
        for (var m = 0; m < layers.length; m++) {
            if (layers[m].typename !== "ArtLayer") continue;
            var isAdj = false;
            for (var j = 0; j < adjKinds.length; j++) {
                if (layers[m].kind === adjKinds[j]) { isAdj = true; break; }
            }
            if (isAdj) {
                layers[m].visible = true;
                showParentGroups(layers[m]);
            }
        }
    }

    function showParentGroups(layer) {
        try {
            var parent = layer.parent;
            while (parent && parent.typename === "LayerSet") {
                parent.visible = true;
                parent = parent.parent;
            }
        } catch (e) { /* reached document level */ }
    }
})();
