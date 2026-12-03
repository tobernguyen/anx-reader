import 'package:anx_reader/l10n/generated/L10n.dart';
import 'package:anx_reader/widgets/reading_page/embedded_translation_tooltip.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('returns the Select text action and consumes outside taps',
      (tester) async {
    bool? selection;
    var outsideTaps = 0;
    await tester.pumpWidget(MaterialApp(
      localizationsDelegates: L10n.localizationsDelegates,
      supportedLocales: L10n.supportedLocales,
      home: Scaffold(
        body: Builder(
          builder: (context) => GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => outsideTaps++,
            child: Center(
              child: TextButton(
                onPressed: () async {
                  selection = await showEmbeddedTranslationTooltip(
                    context,
                    anchor: const Rect.fromLTWH(350, 280, 30, 20),
                    text: 'Giữ ở đây.',
                  );
                },
                child: const Text('Read'),
              ),
            ),
          ),
        ),
      ),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Read'));
    await tester.pumpAndSettle();
    expect(find.text('Giữ ở đây.'), findsOneWidget);
    await tester.tap(find.text('Select text'));
    await tester.pumpAndSettle();
    expect(selection, isTrue);

    await tester.tap(find.text('Read'));
    await tester.pumpAndSettle();
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();
    expect(selection, isNull);
    expect(outsideTaps, 0);
    expect(find.text('Giữ ở đây.'), findsNothing);

    await tester.tap(find.text('Read'));
    await tester.pumpAndSettle();
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Giữ ở đây.'), findsNothing);
  });
}
