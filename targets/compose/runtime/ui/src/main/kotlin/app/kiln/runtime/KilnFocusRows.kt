package app.kiln.runtime

/** Publication policy for screens that hold visible rows during navigation. */
class KilnFocusRows(order: List<String>, rows: Map<String, List<String>>) {
    var order = order
        private set
    var rows = rows
        private set
    var deferred = emptyList<String>()
        private set
    private var latest: Pair<List<String>, Map<String, List<String>>>? = null

    fun submit(order: List<String>, rows: Map<String, List<String>>, activeZone: String?, forced: Boolean = false) {
        latest = order to rows
        publish(activeZone, forced)
    }

    fun approach(activeZone: String?) {
        if (deferred.isNotEmpty()) publish(activeZone, false)
    }

    private fun publish(activeZone: String?, forced: Boolean) {
        val (nextOrder, nextRows) = latest ?: return
        val oldIndex = order.indexOf(activeZone)
        val newIndex = nextOrder.indexOf(activeZone)
        val hold = linkedSetOf<String>()
        if (!forced && activeZone != null && oldIndex >= 0) {
            if (newIndex >= 0) {
                hold += nextOrder.take(newIndex).filterNot(order::contains)
                hold += order.take(oldIndex).filterNot(nextOrder::contains)
                val replacement = nextRows[activeZone].orEmpty()
                if (rows[activeZone].orEmpty().withIndex().any { (index, id) -> replacement.getOrNull(index) != id }) {
                    hold += activeZone
                }
            } else hold += activeZone
        }
        val effective = nextOrder.filter { it !in hold || it in order }.toMutableList()
        order.forEachIndexed { index, zone ->
            if (zone in hold && zone !in effective) effective.add(index.coerceAtMost(effective.size), zone)
        }
        rows = effective.associateWith { (if (it in hold) rows else nextRows)[it].orEmpty() }
        order = effective
        deferred = hold.toList()
    }
}
