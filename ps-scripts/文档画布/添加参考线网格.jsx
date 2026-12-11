/*
 * AddGuideGrid.jsx
 * Creates a grid of guides on the document for layout alignment.
 * Supports columns, rows, margins, and gutters.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var dlg = new Window("dialog", "Add Guide Grid");

        var gridPanel = dlg.add("panel", undefined, "Grid Layout");
        gridPanel.orientation = "column";
        gridPanel.alignChildren = ["left", "center"];
        var colGrp = gridPanel.add("group");
        colGrp.add("statictext", undefined, "Columns:");
        var colField = colGrp.add("edittext", undefined, "12");
        colField.characters = 4;
        var rowGrp = gridPanel.add("group");
        rowGrp.add("statictext", undefined, "Rows:");
        var rowField = rowGrp.add("edittext", undefined, "1");
        rowField.characters = 4;

        var marginPanel = dlg.add("panel", undefined, "Margins (px)");
        marginPanel.orientation = "row";
        marginPanel.add("statictext", undefined, "Top:");
        var mTop = marginPanel.add("edittext", undefined, "0");
        mTop.characters = 5;
        marginPanel.add("statictext", undefined, "Right:");
        var mRight = marginPanel.add("edittext", undefined, "0");
        mRight.characters = 5;
        marginPanel.add("statictext", undefined, "Bottom:");
        var mBottom = marginPanel.add("edittext", undefined, "0");
        mBottom.characters = 5;
        marginPanel.add("statictext", undefined, "Left:");
        var mLeft = marginPanel.add("edittext", undefined, "0");
        mLeft.characters = 5;

        var gutterGrp = dlg.add("group");
        gutterGrp.add("statictext", undefined, "Gutter width (px):");
        var gutterField = gutterGrp.add("edittext", undefined, "20");
        gutterField.characters = 6;

        var optPanel = dlg.add("panel", undefined, "Additional Guides");
        optPanel.alignChildren = ["left", "center"];
        var centerH = optPanel.add("checkbox", undefined, "Horizontal center");
        centerH.value = false;
        var centerV = optPanel.add("checkbox", undefined, "Vertical center");
        centerV.value = false;
        var thirds = optPanel.add("checkbox", undefined, "Rule of thirds");
        thirds.value = false;
        var goldenRatio = optPanel.add("checkbox", undefined, "Golden ratio");
        goldenRatio.value = false;

        var clearExisting = dlg.add("checkbox", undefined, "Clear existing guides first");
        clearExisting.value = true;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Create", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var cols = parseInt(colField.text, 10);
        var rows = parseInt(rowField.text, 10);
        var marginTop = parseInt(mTop.text, 10);
        var marginRight = parseInt(mRight.text, 10);
        var marginBottom = parseInt(mBottom.text, 10);
        var marginLeft = parseInt(mLeft.text, 10);
        var gutter = parseInt(gutterField.text, 10);

        // Validate inputs (use sensible defaults / abort on invalid)
        if (isNaN(cols) || cols < 0) cols = 0;
        if (isNaN(rows) || rows < 0) rows = 0;
        if (isNaN(marginTop) || marginTop < 0) marginTop = 0;
        if (isNaN(marginRight) || marginRight < 0) marginRight = 0;
        if (isNaN(marginBottom) || marginBottom < 0) marginBottom = 0;
        if (isNaN(marginLeft) || marginLeft < 0) marginLeft = 0;
        if (isNaN(gutter) || gutter < 0) gutter = 0;

        if (cols <= 0 && rows <= 1 && !centerH.value && !centerV.value && !thirds.value && !goldenRatio.value &&
            marginTop <= 0 && marginRight <= 0 && marginBottom <= 0 && marginLeft <= 0) {
            alert("Nothing to create. Enter columns/rows or select additional guides.");
            return;
        }

        var docW = doc.width.as("px");
        var docH = doc.height.as("px");

        // Validate fit before destroying the user's existing guides
        var availW = docW - marginLeft - marginRight - (gutter * (cols - 1));
        var availH = docH - marginTop - marginBottom - (gutter * (rows - 1));
        if ((cols > 0 && availW <= 0) || (rows > 0 && availH <= 0)) {
            alert("Margins/gutters leave no room for the grid.");
            return;
        }

        // Clear existing guides
        if (clearExisting.value) {
            try {
                doc.guides.removeAll();
            } catch (eClear) {
                // removeAll can fail on some hosts; fall back to per-guide removal (backwards)
                for (var g = doc.guides.length - 1; g >= 0; g--) doc.guides[g].remove();
            }
        }

        var guideCount = 0;

        // Margin guides (independent of columns/rows)
        if (marginLeft > 0) { doc.guides.add(Direction.VERTICAL, UnitValue(marginLeft, "px")); guideCount++; }
        if (marginRight > 0) { doc.guides.add(Direction.VERTICAL, UnitValue(docW - marginRight, "px")); guideCount++; }
        if (marginTop > 0) { doc.guides.add(Direction.HORIZONTAL, UnitValue(marginTop, "px")); guideCount++; }
        if (marginBottom > 0) { doc.guides.add(Direction.HORIZONTAL, UnitValue(docH - marginBottom, "px")); guideCount++; }

        // Column guides
        if (cols > 0) {
            var colW = availW / cols;

            for (var c = 1; c < cols; c++) {
                var x = marginLeft + c * colW + (c - 1) * gutter;
                doc.guides.add(Direction.VERTICAL, UnitValue(x, "px"));
                guideCount++;
                // With no gutter the second guide would coincide with the first
                if (gutter > 0) {
                    doc.guides.add(Direction.VERTICAL, UnitValue(x + gutter, "px"));
                    guideCount++;
                }
            }
        }

        // Row guides
        if (rows > 1) {
            var rowH = availH / rows;

            for (var r = 1; r < rows; r++) {
                var y = marginTop + r * rowH + (r - 1) * gutter;
                doc.guides.add(Direction.HORIZONTAL, UnitValue(y, "px"));
                guideCount++;
                // With no gutter the second guide would coincide with the first
                if (gutter > 0) {
                    doc.guides.add(Direction.HORIZONTAL, UnitValue(y + gutter, "px"));
                    guideCount++;
                }
            }
        }

        // Center guides
        if (centerH.value) { doc.guides.add(Direction.HORIZONTAL, UnitValue(docH / 2, "px")); guideCount++; }
        if (centerV.value) { doc.guides.add(Direction.VERTICAL, UnitValue(docW / 2, "px")); guideCount++; }

        // Rule of thirds
        if (thirds.value) {
            doc.guides.add(Direction.VERTICAL, UnitValue(docW / 3, "px"));
            doc.guides.add(Direction.VERTICAL, UnitValue(docW * 2 / 3, "px"));
            doc.guides.add(Direction.HORIZONTAL, UnitValue(docH / 3, "px"));
            doc.guides.add(Direction.HORIZONTAL, UnitValue(docH * 2 / 3, "px"));
            guideCount += 4;
        }

        // Golden ratio
        if (goldenRatio.value) {
            var phi = 1.6180339887;
            doc.guides.add(Direction.VERTICAL, UnitValue(docW / phi, "px"));
            doc.guides.add(Direction.VERTICAL, UnitValue(docW - docW / phi, "px"));
            doc.guides.add(Direction.HORIZONTAL, UnitValue(docH / phi, "px"));
            doc.guides.add(Direction.HORIZONTAL, UnitValue(docH - docH / phi, "px"));
            guideCount += 4;
        }

        alert("Created " + guideCount + " guides.");

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }
})();
