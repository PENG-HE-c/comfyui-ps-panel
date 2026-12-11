/*
 * TextStyleCopier.jsx
 * Copies text formatting (font, size, color, style) from one text layer
 * and applies it to all other text layers.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var activeLayer = doc.activeLayer;

    if (activeLayer.typename !== "ArtLayer" || activeLayer.kind !== LayerKind.TEXT) {
        alert("Please select a text layer as the source style.");
        return;
    }

    var sourceItem = activeLayer.textItem;

    var dlg = new Window("dialog", "Text Style Copier");
    dlg.add("statictext", undefined, "Source: " + activeLayer.name);
    try {
        dlg.add("statictext", undefined, "Font: " + sourceItem.font + " @ " + sourceItem.size);
    } catch (e) {
        dlg.add("statictext", undefined, "Font: (mixed formatting)");
    }

    var propPanel = dlg.add("panel", undefined, "Properties to Copy");
    propPanel.alignChildren = ["left", "center"];
    var copyFont = propPanel.add("checkbox", undefined, "Font family");
    copyFont.value = true;
    var copySize = propPanel.add("checkbox", undefined, "Font size");
    copySize.value = true;
    var copyColor = propPanel.add("checkbox", undefined, "Text color");
    copyColor.value = true;
    var copyStyle = propPanel.add("checkbox", undefined, "Bold/Italic style");
    copyStyle.value = true;
    var copyJust = propPanel.add("checkbox", undefined, "Justification (alignment)");
    copyJust.value = false;
    var copyTracking = propPanel.add("checkbox", undefined, "Tracking");
    copyTracking.value = false;
    var copyLeading = propPanel.add("checkbox", undefined, "Leading (line spacing)");
    copyLeading.value = false;

    var targetPanel = dlg.add("panel", undefined, "Apply To");
    var allText = targetPanel.add("radiobutton", undefined, "All text layers");
    var sameGroup = targetPanel.add("radiobutton", undefined, "Text layers in same group only");
    allText.value = true;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Apply", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    // "Same group only" needs the source layer to actually be inside a group;
    // otherwise the scope would silently widen to the whole document.
    if (sameGroup.value && activeLayer.parent.typename !== "LayerSet") {
        alert("The source layer is not inside a group.");
        return;
    }

    var textLayers = [];
    var container = sameGroup.value && activeLayer.parent.typename === "LayerSet" ? activeLayer.parent : doc;
    findTextLayers(container, textLayers);

    var updated = 0;
    for (var i = 0; i < textLayers.length; i++) {
        if (textLayers[i] === activeLayer) continue;
        try {
            var ti = textLayers[i].textItem;
            // Only count the layer as updated when at least one property was applied.
            var changedAny = false;
            if (copyFont.value) { try { ti.font = sourceItem.font; changedAny = true; } catch (e) {} }
            if (copySize.value) { try { ti.size = sourceItem.size; changedAny = true; } catch (e) {} }
            if (copyColor.value) { try { ti.color = sourceItem.color; changedAny = true; } catch (e) {} }
            if (copyStyle.value) {
                try { ti.fauxBold = sourceItem.fauxBold; changedAny = true; } catch (e) {}
                try { ti.fauxItalic = sourceItem.fauxItalic; changedAny = true; } catch (e) {}
            }
            if (copyJust.value) { try { ti.justification = sourceItem.justification; changedAny = true; } catch (e) {} }
            if (copyTracking.value) { try { ti.tracking = sourceItem.tracking; changedAny = true; } catch (e) {} }
            if (copyLeading.value) { try { ti.leading = sourceItem.leading; changedAny = true; } catch (e) {} }
            if (changedAny) updated++;
        } catch (err) { /* skip */ }
    }

    alert("Applied style to " + updated + " text layers.");

    function findTextLayers(container, result) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (lyr.typename === "ArtLayer" && lyr.kind === LayerKind.TEXT) {
                result.push(lyr);
            } else if (lyr.typename === "LayerSet") {
                findTextLayers(lyr, result);
            }
        }
    }
})();
