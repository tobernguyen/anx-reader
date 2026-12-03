import 'dart:math' as math;

import 'package:anx_reader/l10n/generated/L10n.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart' show Bidi;

Future<bool?> showEmbeddedTranslationTooltip(
  BuildContext context, {
  required Rect anchor,
  required String text,
}) =>
    showDialog<bool>(
      context: context,
      barrierColor: Colors.transparent,
      builder: (context) {
        final l10n = L10n.of(context);
        final padding = MediaQuery.paddingOf(context);
        return CustomSingleChildLayout(
          delegate: _TooltipLayout(
            anchor.shift(Offset(-padding.left, -padding.top)),
          ),
          child: Material(
            color: Theme.of(context).colorScheme.surface,
            elevation: 6,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: BorderSide(
                color: Theme.of(context).colorScheme.outlineVariant,
              ),
            ),
            clipBehavior: Clip.antiAlias,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 12, 4),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    l10n.readingPageEmbeddedTranslation,
                    style: Theme.of(context).textTheme.labelLarge,
                  ),
                  const SizedBox(height: 8),
                  Flexible(
                    child: SingleChildScrollView(
                      primary: false,
                      child: Text(
                        text,
                        textDirection: Bidi.detectRtlDirectionality(text)
                            ? TextDirection.rtl
                            : TextDirection.ltr,
                        style: Theme.of(context).textTheme.bodyLarge,
                      ),
                    ),
                  ),
                  Align(
                    alignment: AlignmentDirectional.centerEnd,
                    child: TextButton(
                      onPressed: () => Navigator.of(context).pop(true),
                      child: Text(l10n.readingPageSelectText),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );

class _TooltipLayout extends SingleChildLayoutDelegate {
  const _TooltipLayout(this.anchor);

  final Rect anchor;
  static const double _gap = 8;

  @override
  BoxConstraints getConstraintsForChild(BoxConstraints constraints) {
    final size = constraints.biggest;
    final width = (size.width - _gap * 2).clamp(0.0, 360.0).toDouble();
    final available = math.max(anchor.top, size.height - anchor.bottom);
    final height = (available - _gap * 2)
        .clamp(math.min(130.0, size.height), math.min(320.0, size.height))
        .toDouble();
    return BoxConstraints(minWidth: width, maxWidth: width, maxHeight: height);
  }

  @override
  Offset getPositionForChild(Size size, Size childSize) {
    final left = anchor.center.dx - childSize.width / 2;
    final above = anchor.top;
    final below = size.height - anchor.bottom;
    final top = below >= childSize.height + _gap * 2 || below >= above
        ? anchor.bottom + _gap
        : anchor.top - childSize.height - _gap;
    return Offset(
      left
          .clamp(_gap, math.max(_gap, size.width - childSize.width - _gap))
          .toDouble(),
      top
          .clamp(_gap, math.max(_gap, size.height - childSize.height - _gap))
          .toDouble(),
    );
  }

  @override
  bool shouldRelayout(_TooltipLayout oldDelegate) =>
      anchor != oldDelegate.anchor;
}
