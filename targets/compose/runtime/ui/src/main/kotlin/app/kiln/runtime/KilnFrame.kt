package app.kiln.runtime

import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.RowScope
import androidx.compose.runtime.Composable

// KILN-94: a container and its content, declared apart. What the frame reads (the state of a class,
// an id, a label) composes the frame alone: the content is the same lambda, so it is skipped. A
// change of the content composes it without the frame. No layout node is added.

@Composable
fun KilnBoxFrame(
    frame: @Composable (@Composable BoxScope.() -> Unit) -> Unit,
    content: @Composable BoxScope.() -> Unit,
) = frame(content)

@Composable
fun KilnRowFrame(
    frame: @Composable (@Composable RowScope.() -> Unit) -> Unit,
    content: @Composable RowScope.() -> Unit,
) = frame(content)

@Composable
fun KilnColumnFrame(
    frame: @Composable (@Composable ColumnScope.() -> Unit) -> Unit,
    content: @Composable ColumnScope.() -> Unit,
) = frame(content)

@Composable
fun KilnFlexFrame(
    frame: @Composable (@Composable () -> Unit) -> Unit,
    content: @Composable () -> Unit,
) = frame(content)
