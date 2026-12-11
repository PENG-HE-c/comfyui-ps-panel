/*
 * CopyLayerStyles.jsx
 * Copies blend mode, opacity, and fill opacity from the active layer
 * to all other selected or matching layers. Uses Action Manager for
 * layer style copying.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var sourceLayer = doc.activeLayer;

    var dlg = new Window("dialog", "Copy Layer Properties");

    var srcPanel = dlg.add("panel", undefined, "Source: " + sourceLayer.name);
    srcPanel.add("statictext", undefined, "Blend Mode: " + sourceLayer.blendMode.toString().replace("BlendMode.", ""));
    srcPanel.add("statictext", undefined, "Opacity: " + Math.round(sourceLayer.opacity) + "%");

    var propPanel = dlg.add("panel", undefined, "Properties to Copy");
    propPanel.orientation = "column";
    propPanel.alignChildren = ["left", "center"];
    var copyBlend = propPanel.add("checkbox", undefined, "Blend Mode");
    copyBlend.value = true;
    var copyOpacity = propPanel.add("checkbox", undefined, "Opacity");
    copyOpacity.value = true;
    var copyFillOpacity = propPanel.add("checkbox", undefined, "Fill Opacity");
    copyFillOpacity.value = false;
    var copyVisible = propPanel.add("checkbox", undefined, "Visibility");
    copyVisible.value = false;
    var copyLock = propPanel.add("checkbox", undefined, "Lock state");
    copyLock.value = false;

    var targetPanel = dlg.add("panel", undefined, "Apply To");
    targetPanel.orientation = "column";
    targetPanel.alignChildren = ["left", "center"];
    var allLayers = targetPanel.add("radiobutton", undefined, "All layers");
    var visibleOnly = targetPanel.add("radiobutton", undefined, "Visible layers only");
    var namePattern = targetPanel.add("radiobutton", undefined, "Layers matching pattern:");
    allLayers.value = true;

    var patternGrp = targetPanel.add("group");
    var patternField = patternGrp.add("edittext", undefined, "");
    patternField.characters = 20;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Apply", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var layers = [];
    gatherLayers(doc, layers);

    var applied = 0;
    var skipped = 0;
    for (var i = 0; i < layers.length; i++) {
        var lyr = layers[i];
        if (lyr === sourceLayer) continue;

        // Scope check
        if (visibleOnly.value && !lyr.visible) continue;
        if (namePattern.value) {
            var pat = patternField.text.toLowerCase();
            if (lyr.name.toLowerCase().indexOf(pat) === -1) continue;
        }

        // Background layers can't take blend mode / opacity / locks; skip explicitly
        // so the "applied" count reflects reality rather than counting a no-op.
        var isBg = false;
        try { isBg = lyr.isBackgroundLayer; } catch (eBg) {}
        if (isBg) { skipped++; continue; }

        // Each property gets its own try/catch: one unsupported property (e.g.
        // fillOpacity on a group) must not discard the ones already applied.
        var changedAny = false;
        if (copyBlend.value) { try { lyr.blendMode = sourceLayer.blendMode; changedAny = true; } catch (eB) {} }
        if (copyOpacity.value) { try { lyr.opacity = sourceLayer.opacity; changedAny = true; } catch (eO) {} }
        if (copyFillOpacity.value) { try { lyr.fillOpacity = sourceLayer.fillOpacity; changedAny = true; } catch (eF) {} }
        if (copyVisible.value) { try { lyr.visible = sourceLayer.visible; changedAny = true; } catch (eV) {} }
        if (copyLock.value) { try { lyr.allLocked = sourceLayer.allLocked; changedAny = true; } catch (eL) {} }

        if (changedAny) applied++;
        else skipped++;
    }

    var msg = "Properties applied to " + applied + " layers.";
    if (skipped > 0) msg += "\n" + skipped + " layer(s) skipped (background/unsupported).";
    alert(msg);

    function gatherLayers(container, result) {
        for (var i = 0; i < container.layers.length; i++) {
            result.push(container.layers[i]);
            if (container.layers[i].typename === "LayerSet") {
                gatherLayers(container.layers[i], result);
            }
        }
    }
})();
