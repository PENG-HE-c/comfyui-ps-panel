/*
 * CollectSimilarLayers.jsx
 * Groups layers by type (text, shapes, smart objects, etc.) into
 * organized folder groups automatically.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    var dlg = new Window("dialog", "Collect Similar Layers");

    var optPanel = dlg.add("panel", undefined, "Group By");
    optPanel.alignChildren = ["left", "center"];
    var byType = optPanel.add("radiobutton", undefined, "Layer type (text, shapes, raster, etc.)");
    var byBlend = optPanel.add("radiobutton", undefined, "Blend mode");
    var byVisibility = optPanel.add("radiobutton", undefined, "Visibility (visible vs hidden)");
    byType.value = true;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Collect", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    // Gather all top-level layers, top-first so PLACEATEND moves preserve the
    // original stacking order inside each created group.
    var layers = [];
    for (var i = 0; i < doc.layers.length; i++) {
        layers.push(doc.layers[i]);
    }

    var failed = 0;
    if (byType.value) {
        var categories = {};
        for (var t = 0; t < layers.length; t++) {
            var lyr = layers[t];
            var cat;
            if (lyr.typename === "LayerSet") cat = "Groups";
            else if (lyr.isBackgroundLayer) cat = "Background";
            else if (lyr.kind === LayerKind.TEXT) cat = "Text Layers";
            else if (lyr.kind === LayerKind.SMARTOBJECT) cat = "Smart Objects";
            else if (lyr.kind === LayerKind.SOLIDFILL) cat = "Solid Fills";
            else if (lyr.kind === LayerKind.NORMAL) cat = "Raster Layers";
            else cat = "Other";

            if (!categories[cat]) categories[cat] = [];
            categories[cat].push(lyr);
        }
        failed = moveToGroups(doc, categories);
    } else if (byBlend.value) {
        var blendCats = {};
        for (var b = 0; b < layers.length; b++) {
            var bm = layers[b].blendMode.toString().replace("BlendMode.", "");
            if (!blendCats[bm]) blendCats[bm] = [];
            blendCats[bm].push(layers[b]);
        }
        failed = moveToGroups(doc, blendCats);
    } else {
        var visCats = { "Visible": [], "Hidden": [] };
        for (var v = 0; v < layers.length; v++) {
            visCats[layers[v].visible ? "Visible" : "Hidden"].push(layers[v]);
        }
        failed = moveToGroups(doc, visCats);
    }

    var msg = "Layers collected into groups.";
    if (failed > 0) msg += "\n" + failed + " layer(s) could not be moved into their group.";
    alert(msg);

    function moveToGroups(doc, categories) {
        var failedCount = 0;

        // for..in enumeration order is engine-dependent; use a fixed order for
        // the known categories, then append any remaining keys (blend mode names).
        var knownOrder = ["Groups", "Text Layers", "Smart Objects", "Solid Fills",
                          "Raster Layers", "Other", "Visible", "Hidden", "Background"];
        var orderedKeys = [];
        var handled = {};
        for (var k = 0; k < knownOrder.length; k++) {
            if (categories[knownOrder[k]]) {
                orderedKeys.push(knownOrder[k]);
                handled[knownOrder[k]] = true;
            }
        }
        for (var extraCat in categories) {
            if (!handled[extraCat]) orderedKeys.push(extraCat);
        }

        for (var c = 0; c < orderedKeys.length; c++) {
            var cat = orderedKeys[c];
            if (categories[cat].length === 0) continue;
            if (cat === "Background") continue; // Can't move background

            var group = doc.layerSets.add();
            group.name = cat;

            for (var i = 0; i < categories[cat].length; i++) {
                try {
                    if (categories[cat][i].isBackgroundLayer) {
                        failedCount++; // background can't be moved
                    } else {
                        categories[cat][i].move(group, ElementPlacement.PLACEATEND);
                    }
                } catch (e) {
                    failedCount++; // locked / unmovable layer
                }
            }

            // Remove empty groups
            if (group.layers.length === 0) group.remove();
        }
        return failedCount;
    }
})();
