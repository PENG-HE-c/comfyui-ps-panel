/*
 * DistributeLayersEvenly.jsx
 * Distributes layers evenly across the canvas horizontally or vertically.
 * Useful for creating grids or evenly spaced compositions.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var doc = app.activeDocument;

        var dlg = new Window("dialog", "Distribute Layers Evenly");

        var dirPanel = dlg.add("panel", undefined, "Distribution");
        dirPanel.orientation = "column";
        dirPanel.alignChildren = ["left", "center"];
        var horizRadio = dirPanel.add("radiobutton", undefined, "Horizontal (left to right)");
        var vertRadio = dirPanel.add("radiobutton", undefined, "Vertical (top to bottom)");
        var gridRadio = dirPanel.add("radiobutton", undefined, "Grid");
        horizRadio.value = true;

        var gridPanel = dlg.add("panel", undefined, "Grid Settings");
        gridPanel.orientation = "row";
        gridPanel.add("statictext", undefined, "Columns:");
        var colField = gridPanel.add("edittext", undefined, "3");
        colField.characters = 4;
        gridPanel.enabled = false;

        gridRadio.onClick = function () { gridPanel.enabled = true; };
        horizRadio.onClick = function () { gridPanel.enabled = false; };
        vertRadio.onClick = function () { gridPanel.enabled = false; };

        var scopePanel = dlg.add("panel", undefined, "Scope");
        scopePanel.orientation = "column";
        scopePanel.alignChildren = ["left", "center"];
        var allLayersRadio = scopePanel.add("radiobutton", undefined, "All visible layers");
        var topLayersRadio = scopePanel.add("radiobutton", undefined, "Top-level layers only");
        allLayersRadio.value = true;

        var marginPanel = dlg.add("panel", undefined, "Spacing");
        marginPanel.orientation = "row";
        marginPanel.add("statictext", undefined, "Margin (px):");
        var marginField = marginPanel.add("edittext", undefined, "10");
        marginField.characters = 6;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Distribute", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var isHorizontal = horizRadio.value;
        var isVertical = vertRadio.value;
        var isGrid = gridRadio.value;
        var columns = parseInt(colField.text, 10) || 3;
        var margin = parseInt(marginField.text, 10);
        if (isNaN(margin) || margin < 0) margin = 0;
        var topOnly = topLayersRadio.value;

        var layers = [];
        if (topOnly) {
            for (var i = 0; i < doc.layers.length; i++) {
                if (doc.layers[i].visible && !isUnmovable(doc.layers[i])) layers.push(doc.layers[i]);
            }
        } else {
            gatherVisibleLayers(doc, layers);
        }

        if (layers.length < 2) { alert("Need at least 2 visible layers."); return; }

        var canvasW = doc.width.as("px");
        var canvasH = doc.height.as("px");
        var skipped = 0;

        if (isGrid) {
            var rows = Math.ceil(layers.length / columns);
            var cellW = (canvasW - margin * (columns + 1)) / columns;
            var cellH = (canvasH - margin * (rows + 1)) / rows;

            if (cellW <= 0 || cellH <= 0) {
                alert("Margin is too large for the canvas/column count — no room to distribute. Reduce the margin or columns.");
                return;
            }

            for (var g = 0; g < layers.length; g++) {
                var col = g % columns;
                var row = Math.floor(g / columns);
                var targetX = margin + col * (cellW + margin) + cellW / 2;
                var targetY = margin + row * (cellH + margin) + cellH / 2;
                if (!centerLayerAt(layers[g], targetX, targetY)) skipped++;
            }
        } else if (isHorizontal) {
            var totalWidth = canvasW - margin * 2;
            var spacing = totalWidth / layers.length;
            if (spacing <= 0) {
                alert("Margin is too large for the canvas width — no room to distribute. Reduce the margin.");
                return;
            }
            for (var h = 0; h < layers.length; h++) {
                var xPos = margin + spacing * h + spacing / 2;
                var yPos = canvasH / 2;
                if (!centerLayerAt(layers[h], xPos, yPos)) skipped++;
            }
        } else {
            var totalHeight = canvasH - margin * 2;
            var vSpacing = totalHeight / layers.length;
            if (vSpacing <= 0) {
                alert("Margin is too large for the canvas height — no room to distribute. Reduce the margin.");
                return;
            }
            for (var v = 0; v < layers.length; v++) {
                var xPosV = canvasW / 2;
                var yPosV = margin + vSpacing * v + vSpacing / 2;
                if (!centerLayerAt(layers[v], xPosV, yPosV)) skipped++;
            }
        }

        var msg = "Distributed " + (layers.length - skipped) + " layers.";
        if (skipped > 0) msg += "\n" + skipped + " layer(s) skipped (locked/unmovable).";
        alert(msg);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }

    function gatherVisibleLayers(container, result) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (!lyr.visible) continue;
            if (lyr.typename === "ArtLayer") {
                if (!isUnmovable(lyr)) result.push(lyr);
            } else if (lyr.typename === "LayerSet") {
                gatherVisibleLayers(lyr, result);
            }
        }
    }

    function isUnmovable(lyr) {
        // Background and fully locked layers make translate() throw.
        try {
            if (lyr.typename === "ArtLayer" && lyr.isBackgroundLayer) return true;
            if (lyr.allLocked) return true;
        } catch (eLk) {}
        return false;
    }

    // Returns false if the layer could not be moved (locked/unsupported).
    function centerLayerAt(layer, targetX, targetY) {
        try {
            var bounds = layer.bounds;
            var currentX = (bounds[0].as("px") + bounds[2].as("px")) / 2;
            var currentY = (bounds[1].as("px") + bounds[3].as("px")) / 2;
            var deltaX = targetX - currentX;
            var deltaY = targetY - currentY;
            layer.translate(UnitValue(deltaX, "px"), UnitValue(deltaY, "px"));
            return true;
        } catch (eMove) {
            return false;
        }
    }
})();
