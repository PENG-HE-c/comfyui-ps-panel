/*
 * LoremIpsumGenerator.jsx
 * Creates text layers with Lorem Ipsum placeholder text.
 * Configurable paragraph count and text style.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;
    var savedTypeUnits = app.preferences.typeUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.preferences.typeUnits = TypeUnits.POINTS;

        var dlg = new Window("dialog", "Lorem Ipsum Generator");

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];

        var paraGrp = optPanel.add("group");
        paraGrp.add("statictext", undefined, "Paragraphs:");
        var paraField = paraGrp.add("edittext", undefined, "3");
        paraField.characters = 4;

        var typeGrp = optPanel.add("group");
        typeGrp.add("statictext", undefined, "Text type:");
        var typeDrop = typeGrp.add("dropdownlist", undefined, ["Point Text", "Paragraph Text"]);
        typeDrop.selection = 1;

        var sizeGrp = optPanel.add("group");
        sizeGrp.add("statictext", undefined, "Font size (pt):");
        var sizeField = sizeGrp.add("edittext", undefined, "12");
        sizeField.characters = 6;

        var fontGrp = optPanel.add("group");
        fontGrp.add("statictext", undefined, "Font:");
        var fontField = fontGrp.add("edittext", undefined, "ArialMT");
        fontField.characters = 20;

        var widthGrp = optPanel.add("group");
        widthGrp.add("statictext", undefined, "Box width (px):");
        var widthField = widthGrp.add("edittext", undefined, "400");
        widthField.characters = 6;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Create", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var numParagraphs = parseInt(paraField.text, 10);
        var useParagraphText = (typeDrop.selection.index === 1);
        var fontSize = parseInt(sizeField.text, 10);
        var fontName = fontField.text;
        var boxWidth = parseInt(widthField.text, 10);

        // Validate numeric inputs before modifying the document
        if (isNaN(numParagraphs) || numParagraphs < 1) {
            alert("Number of paragraphs must be a whole number of at least 1.");
            return;
        }
        if (isNaN(fontSize) || fontSize <= 0) {
            alert("Font size must be a number greater than 0.");
            return;
        }
        if (useParagraphText && (isNaN(boxWidth) || boxWidth <= 0)) {
            alert("Box width must be a number greater than 0.");
            return;
        }

        var loremText = generateLorem(numParagraphs);

        var textLayer = doc.artLayers.add();
        textLayer.kind = LayerKind.TEXT;
        textLayer.name = "Lorem Ipsum";

        var ti = textLayer.textItem;
        // An invalid font name must not abort and leave a half-configured layer;
        // fall back to the first installed font (or the layer's default) instead.
        try {
            ti.font = fontName;
        } catch (fontErr) {
            try { ti.font = app.fonts[0].postScriptName; } catch (fbErr) { /* leave default font */ }
        }
        ti.size = UnitValue(fontSize, "pt");
        ti.color = makeSolidColor(0, 0, 0);
        ti.antiAliasMethod = AntiAlias.SMOOTH;

        if (useParagraphText) {
            ti.kind = TextType.PARAGRAPHTEXT;
            ti.width = UnitValue(boxWidth, "px");
            // Heuristic box height sized to the ~450-char paragraphs so the text
            // isn't clipped at higher paragraph counts / font sizes.
            var charsPerLine = Math.max(10, Math.floor(boxWidth / (fontSize * 0.5)));
            var linesPerPara = Math.ceil(450 / charsPerLine) + 1;
            var estH = Math.ceil(numParagraphs * linesPerPara * fontSize * 1.3) + fontSize * 2;
            ti.height = UnitValue(Math.max(boxWidth * 2, estH), "px");
        }

        ti.contents = loremText;
        ti.position = [UnitValue(20, "px"), UnitValue(fontSize + 20, "px")];

        alert("Lorem Ipsum text created with " + numParagraphs + " paragraphs.");

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.preferences.typeUnits = savedTypeUnits;
    }

    function generateLorem(count) {
        var paragraphs = [
            "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
            "Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.",
            "Curabitur pretium tincidunt lacus. Nulla gravida orci a odio. Nullam varius, turpis et commodo pharetra, est eros bibendum elit, nec luctus magna felis sollicitudin mauris. Integer in mauris eu nibh euismod gravida.",
            "Praesent blandit dolor. Sed non quam. In vel mi sit amet augue congue elementum. Morbi in ipsum sit amet pede facilisis laoreet. Donec lacus nunc, viverra nec, blandit vel, egestas et, augue.",
            "Vestibulum tincidunt malesuada tellus. Ut ultrices ultrices enim. Curabitur sit amet mauris. Morbi in dui quis est pulvinar ullamcorper. Nulla facilisi. Integer lacinia sollicitudin massa.",
            "Cras metus. Sed aliquet risus a tortor. Integer id quam. Morbi mi. Quisque nisl felis, venenatis tristique, dignissim in, ultrices sit amet, augue. Proin sodales libero eget ante.",
            "Aenean lectus. Pellentesque eget nunc. Donec quis orci eget orci vehicula condimentum. Curabitur in libero ut massa volutpat convallis. Morbi odio odio, elementum eu, interdum eu, tincidunt in, leo."
        ];

        var result = [];
        for (var i = 0; i < count; i++) {
            result.push(paragraphs[i % paragraphs.length]);
        }
        // Join with a single "\r" so blocks become consecutive paragraphs;
        // "\r\r" would insert an empty paragraph between each block.
        return result.join("\r");
    }

    function makeSolidColor(r, g, b) {
        var c = new SolidColor();
        c.rgb.red = r;
        c.rgb.green = g;
        c.rgb.blue = b;
        return c;
    }
})();
