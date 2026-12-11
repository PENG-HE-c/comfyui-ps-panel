/*
 * RandomizeLayerOrder.jsx
 * Shuffles the layer order randomly. Useful for creative/generative work.
 * Can randomize within groups or top-level only.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    var dlg = new Window("dialog", "Randomize Layer Order");
    var scopePanel = dlg.add("panel", undefined, "Scope");
    var topRadio = scopePanel.add("radiobutton", undefined, "Top-level layers only");
    var activeGroupRadio = scopePanel.add("radiobutton", undefined, "Within active group");
    topRadio.value = true;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Shuffle", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var container;
    if (activeGroupRadio.value) {
        if (doc.activeLayer.typename !== "LayerSet") {
            alert("The active layer is not a group.");
            return;
        }
        container = doc.activeLayer;
    } else {
        container = doc;
    }

    var layerArray = [];
    for (var i = 0; i < container.layers.length; i++) {
        // A Background layer can't be moved (throws), so exclude it from the shuffle.
        var isBg = false;
        try { isBg = container.layers[i].isBackgroundLayer; } catch (eBg) {}
        if (isBg) continue;
        layerArray.push(container.layers[i]);
    }

    // Fisher-Yates shuffle
    for (var j = layerArray.length - 1; j > 0; j--) {
        var randIndex = Math.floor(Math.random() * (j + 1));
        var temp = layerArray[j];
        layerArray[j] = layerArray[randIndex];
        layerArray[randIndex] = temp;
    }

    // Rearrange layers
    var moved = 0;
    var failedMoves = 0;
    for (var k = 0; k < layerArray.length; k++) {
        try {
            layerArray[k].move(container, ElementPlacement.PLACEATEND);
            moved++;
        } catch (eMove) {
            failedMoves++; // skip layers that can't be moved
        }
    }

    var msg = "Shuffled " + moved + " layers.";
    if (failedMoves > 0) msg += "\n" + failedMoves + " layer(s) could not be moved.";
    alert(msg);
})();
