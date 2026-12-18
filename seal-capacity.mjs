export function startOfCapacityWeek(date){
    const start = new Date(date.getFullYear(),date.getMonth(),date.getDate());
    start.setDate(start.getDate() - start.getDay());
    return start;
}

export function addCapacityDays(date,days){
    return new Date(date.getFullYear(),date.getMonth(),date.getDate()+days);
}

// A physical seal consumes one place even when several records use it.
// Each unassigned request consumes one additional place during its interval.
function findPeak(intervals){
    const edges = intervals.filter(item=>item.resource).flatMap(item=>[
        {at:item.dayStart,resource:item.resource,delta:1},
        {at:item.dayEnd,resource:item.resource,delta:-1}
    ]);
    edges.sort((a,b)=>a.at-b.at || a.delta-b.delta);
    const active = new Map();
    let count = 0;
    let at = null;
    for(const edge of edges){
        const uses = (active.get(edge.resource) || 0) + edge.delta;
        if(uses) active.set(edge.resource,uses);
        else active.delete(edge.resource);
        if(active.size > count){
            count = active.size;
            at = edge.at;
        }
    }
    return {count,at};
}

export function buildCapacityWeek({start,now,seals,records,pending,toDate}){
    const days = Array.from({length:7},(_,index)=>({
        start:addCapacityDays(start,index),
        end:addCapacityDays(start,index+1),
        items:[]
    }));
    const enabled = new Set(seals.filter(seal=>seal.active !== false && seal.name).map(seal=>seal.name));
    const items = [];
    const unscheduled = [];
    for(const record of records){
        const from = toDate(record.borrowTime || record.createdAt)?.getTime();
        const actualEnd = toDate(record.returnTime)?.getTime();
        const estimatedEnd = toDate(record.expectedReturnTime)?.getTime();
        const confirmed = Boolean(record.returnTime);
        const unknownEnd = !confirmed && (estimatedEnd == null || estimatedEnd <= +now);
        const until = confirmed ? actualEnd : unknownEnd ? Infinity : estimatedEnd;
        if(from == null || until == null || until <= from) continue;
        items.push({
            record,kind:"loan",start:from,end:until,unknownEnd,
            resource:enabled.has(record.seal) ? "seal:"+record.seal : null
        });
    }
    for(const record of pending){
        if(["已借出","已轉正式借用","已取消","已拒絕"].includes(record.status)) continue;
        const from = toDate(record.expectedBorrowTime)?.getTime();
        const until = toDate(record.expectedReturnTime)?.getTime();
        if(from == null || until == null || until <= from){
            unscheduled.push(record);
            continue;
        }
        items.push({
            record,kind:"pending",start:from,end:until,unknownEnd:false,
            resource:"pending:"+record.id
        });
    }
    const visible = items.filter(item=>item.start < +days[6].end && item.end > +start);
    for(const day of days){
        day.items = visible.filter(item=>item.start < +day.end && item.end > +day.start)
            .map(item=>({...item,dayStart:Math.max(item.start,+day.start),dayEnd:Math.min(item.end,+day.end)}));
        day.peak = findPeak(day.items);
    }
    return {
        days,visible,unscheduled,capacity:enabled.size,
        peak:Math.max(...days.map(day=>day.peak.count)),
        overloadDays:days.filter(day=>day.peak.count>enabled.size).length,
        pendingCount:visible.filter(item=>item.kind==="pending").length
    };
}
