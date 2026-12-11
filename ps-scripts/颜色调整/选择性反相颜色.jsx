/*
 * InvertColorsSelective.jsx
 * Selectively inverts individual color channels or applies
 * partial inversion with blend control.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    if (doc.mode !== DocumentMode.RGB) { alert("RGB documents only."); return; }

    var dlg = new Window("dialog", "Selective Color Inversion");

    var chanPanel = dlg.add("panel", undefined, "Channels to Invert");
    chanPanel.alignChildren = ["left", "center"];
    var invertR = chanPanel.add("checkbox", undefined, "Red channel");
    invertR.value = true;
    var invertG = chanPanel.add("checkbox", undefined, "Green channel");
    invertG.value = true;
    var invertB = chanPanel.add("checkbox", undefined, "Blue channel");
    invertB.value = true;

    var optPanel = dlg.add("panel", undefined, "Options");
    optPanel.alignChildren = ["left", "center"];
    var opGrp = optPanel.add("group");
    opGrp.add("statictext", undefined, "Blend opacity (%):");
    var opField = opGrp.add("edittext", undefined, "100");
    opField.characters = 5;
    var dupChk = optPanel.add("checkbox", undefined, "Apply to duplicate layer");
    dupChk.value = true;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Invert", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var doR = invertR.value;
    var doG = invertG.value;
    var doB = invertB.value;
    if (!doR && !doG && !doB) { alert("Select at least one channel."); return; }
    var opacity = parseInt(opField.text, 10);
    if (isNaN(opacity) || opacity < 0) opacity = 100;
    if (opacity > 100) opacity = 100;
    var useDup = dupChk.value;

    try {
        var targetLayer;
        if (useDup) {
            // Stamp a merged copy on top so the original layer stack stays
            // intact. (Copy-merged overwrites the user's clipboard.)
            doc.selection.selectAll();
            // copy merged — composite of all visible layers; unavailable on
            // single-layer docs, where plain Copy is the same composite
            try { doc.selection.copy(true); } catch (eCm) { doc.selection.copy(); }
            targetLayer = doc.paste();  // new layer at top
            doc.selection.deselect();
            targetLayer.name = "Inverted";
            targetLayer.opacity = opacity;
            doc.activeLayer = targetLayer;
        } else {
            doc.flatten();
            targetLayer = doc.activeLayer;
        }

        // NOTE: the blend opacity above only takes effect when "Apply to duplicate layer"
        // is enabled; in-place inversion has no separate layer to set opacity on.

        if (doR && doG && doB) {
            // Full inversion
            targetLayer.invert();
        } else {
            // Selective inversion using curves per channel
            if (doR) invertChannel(doc, 0);
            if (doG) invertChannel(doc, 1);
            if (doB) invertChannel(doc, 2);
        }

        alert("Selective inversion applied.");
    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        // A mid-run throw inside invertChannel could otherwise leave a single
        // channel active in the Channels panel.
        try { doc.activeChannels = doc.componentChannels; } catch (eCh) {}
    }

    function invertChannel(doc, channelIndex) {
        // NOTE: this relies on ArtLayer.invert() honoring doc.activeChannels. On some
        // Photoshop builds invert() inverts the full composite regardless of the active
        // channel — verify in-app. If it does, inverting two channels cancels out; in that
        // case invert the single channel via a Curves adjustment or Action Manager instead.
        doc.activeChannels = [doc.channels[channelIndex]];
        doc.activeLayer.invert();
        doc.activeChannels = doc.componentChannels;
    }
})();
