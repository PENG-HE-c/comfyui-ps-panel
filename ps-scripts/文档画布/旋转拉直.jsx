/*
 * RotateStraighten.jsx
 * Rotates the canvas by precise angles or common presets.
 * Includes options for auto-crop after rotation.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    var dlg = new Window("dialog", "Rotate & Straighten");

    var rotPanel = dlg.add("panel", undefined, "Rotation");
    rotPanel.orientation = "column";
    rotPanel.alignChildren = ["left", "center"];

    var presetDrop = rotPanel.add("dropdownlist", undefined, [
        "Custom angle",
        "90\u00B0 Clockwise",
        "90\u00B0 Counter-clockwise",
        "180\u00B0",
        "Flip Horizontal",
        "Flip Vertical"
    ]);
    presetDrop.selection = 0;

    var angleGrp = rotPanel.add("group");
    angleGrp.add("statictext", undefined, "Custom angle (\u00B0):");
    var angleField = angleGrp.add("edittext", undefined, "0");
    angleField.characters = 8;
    rotPanel.add("statictext", undefined, "   (positive = clockwise, negative = counter-clockwise)");

    var optPanel = dlg.add("panel", undefined, "Options");
    optPanel.alignChildren = ["left", "center"];
    var autoCrop = optPanel.add("checkbox", undefined, "Auto-crop to remove empty edges");
    autoCrop.value = true;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Rotate", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var presetIdx = presetDrop.selection.index;
    var shouldAutoCrop = autoCrop.value;

    try {
        var didRotate = false;

        switch (presetIdx) {
            case 0: // Custom
                var angle = parseFloat(angleField.text);
                if (isNaN(angle)) {
                    alert("Please enter a valid number for the custom angle.");
                    return;
                }
                if (angle !== 0) {
                    var origW = doc.width.as("px");
                    var origH = doc.height.as("px");
                    doc.rotateCanvas(angle);
                    // rotateCanvas expands the canvas to the rotated bounding box,
                    // so no edge is ever fully transparent and trim() removes nothing.
                    // Instead, crop to the largest axis-aligned rectangle inscribed
                    // in the rotated original, centered on the new canvas.
                    if (shouldAutoCrop && (Math.abs(angle) % 90) !== 0) {
                        var r = inscribedRect(origW, origH, angle);
                        var cw = doc.width.as("px");
                        var ch = doc.height.as("px");
                        if (r.w < cw || r.h < ch) {
                            var l = Math.max(0, Math.round((cw - r.w) / 2));
                            var t = Math.max(0, Math.round((ch - r.h) / 2));
                            doc.crop([
                                UnitValue(l, "px"), UnitValue(t, "px"),
                                UnitValue(Math.min(cw, Math.round(l + r.w)), "px"),
                                UnitValue(Math.min(ch, Math.round(t + r.h)), "px")
                            ]);
                        }
                    }
                    didRotate = true;
                }
                break;
            case 1: // 90 CW
                doc.rotateCanvas(90);
                didRotate = true;
                break;
            case 2: // 90 CCW
                doc.rotateCanvas(-90);
                didRotate = true;
                break;
            case 3: // 180
                doc.rotateCanvas(180);
                didRotate = true;
                break;
            case 4: // Flip H
                doc.flipCanvas(Direction.HORIZONTAL);
                didRotate = true;
                break;
            case 5: // Flip V
                doc.flipCanvas(Direction.VERTICAL);
                didRotate = true;
                break;
        }

        if (didRotate) alert("Rotation applied.");

    } catch (e) {
        alert("Error: " + e.message);
    }

    // Largest axis-aligned rectangle of the original w x h image that fits
    // entirely inside it after rotation by angleDeg (standard max-area formula).
    function inscribedRect(w, h, angleDeg) {
        var a = Math.abs(angleDeg) % 180;
        if (a > 90) a = 180 - a;
        a = a * Math.PI / 180;
        var sinA = Math.sin(a), cosA = Math.cos(a);
        if (w <= 0 || h <= 0 || (sinA === 0)) return { w: w, h: h };
        var longSide = Math.max(w, h), shortSide = Math.min(w, h);
        var wr, hr;
        if (shortSide <= 2 * sinA * cosA * longSide || Math.abs(sinA - cosA) < 1e-10) {
            // half-constrained case: two crop corners touch the longer rotated side
            var x = 0.5 * shortSide;
            if (w >= h) { wr = x / sinA; hr = x / cosA; }
            else { wr = x / cosA; hr = x / sinA; }
        } else {
            var cos2a = cosA * cosA - sinA * sinA;
            wr = (w * cosA - h * sinA) / cos2a;
            hr = (h * cosA - w * sinA) / cos2a;
        }
        return { w: wr, h: hr };
    }
})();
