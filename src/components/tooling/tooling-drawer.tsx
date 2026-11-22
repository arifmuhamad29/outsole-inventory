"use client"

import React, { useState, useTransition, useEffect, useCallback } from "react"
import { format, isBefore, startOfDay } from "date-fns"
import { updateModelToolingAction } from "@/app/actions/tooling"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Loader2, Save, X, Plus, Trash2, GripVertical, Pencil } from "lucide-react"
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'

// Types
type Phase = {
  id: string
  phaseType: string
  qty: string | null
  size: string | null
  orderDate: Date | null
  targetETA: Date | null
  actualETA: Date | null
  status: string
  remark: string | null
}

type Item = {
  id: string
  category: string
  name: string
  remark: string | null
  phases: Phase[]
}

type ShoeModelWithTooling = {
  id: string
  name: string
  lastUpdated: Date
  toolingItems: Item[]
}

interface ToolingDrawerProps {
  model: ShoeModelWithTooling | null
  isOpen: boolean
  onClose: () => void
  onSaved?: () => void
  isReadOnly?: boolean
}


function StatusBadge({ status }: { status: string }) {
  switch (status) {
    case "EXISTING":
      return <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">EXISTING</Badge>
    case "VERIFIED":
      return <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">VERIFIED</Badge>
    case "ON PROCESS":
      return <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">ON PROCESS</Badge>
    case "NOT USE":
      return <Badge variant="outline" className="bg-slate-100 text-slate-400 border-slate-200">NOT USE</Badge>
    default:
      return <Badge variant="outline">{status}</Badge>
  }
}

// Helper to format Date to YYYY-MM-DD for Input type="date"
const formatDateForInput = (date: Date | null) => {
  if (!date) return ""
  return format(new Date(date), "yyyy-MM-dd")
}

const formatDateForDisplay = (date: Date | null | string) => {
  if (!date) return "-"
  return format(new Date(date), "dd MMM yyyy")
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SortableRowContext = React.createContext<any>(null)

function SortableRow({ id, children, className }: { id: string, children: React.ReactNode, className?: string }) {
  const sortable = useSortable({ id })
  const {
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = sortable

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 1 : 0,
    opacity: isDragging ? 0.5 : 1,
    position: isDragging ? 'relative' as const : undefined,
  }

  return (
    <SortableRowContext.Provider value={sortable}>
      <TableRow ref={setNodeRef} style={style} className={`${className || ""} ${isDragging ? "bg-slate-100 shadow-md" : ""}`}>
        {children}
      </TableRow>
    </SortableRowContext.Provider>
  )
}

function SortableDragHandle() {
  const { attributes, listeners } = React.useContext(SortableRowContext)
  return (
    <Button
      variant="ghost"
      size="icon"
      type="button"
      className="h-6 w-6 cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-800"
      {...attributes}
      {...listeners}
    >
      <GripVertical className="w-4 h-4" />
    </Button>
  )
}

export function ToolingDrawer({ model, isOpen, onClose, onSaved, isReadOnly = false }: ToolingDrawerProps) {
  const [activeTab, setActiveTab] = useState("MST")
  const [isEditing, setIsEditing] = useState(false)
  const [isPending, startTransition] = useTransition()
  const viewOnly = isReadOnly || !isEditing
  
  // Form State
  const [phaseData, setPhaseData] = useState<Record<string, { qty: string, size: string, orderDate: string, targetETA: string, actualETA: string, status: string, remark: string }>>({})
  const [itemNames, setItemNames] = useState<Record<string, string>>({})
  const [localItems, setLocalItems] = useState<Item[]>([])
  const [newItemsList, setNewItemsList] = useState<Item[]>([])
  const [deletedItemsList, setDeletedItemsList] = useState<string[]>([])
  const [orderedItemIds, setOrderedItemIds] = useState<Record<string, string[]>>({
    "BOTTOM TOOLING": [],
    "ASSEMBLY TOOLING": []
  })

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )

  const handleDragEnd = (event: DragEndEvent, category: string) => {
    const { active, over } = event
    if (over && active.id !== over.id) {
      setOrderedItemIds((prev) => {
        const items = prev[category] || []
        const oldIndex = items.indexOf(active.id as string)
        const newIndex = items.indexOf(over.id as string)
        if (oldIndex !== -1 && newIndex !== -1) {
          return {
            ...prev,
            [category]: arrayMove(items, oldIndex, newIndex),
          }
        }
        return prev
      })
    }
  }

  const initializeFromModel = useCallback((targetModel: ShoeModelWithTooling) => {
    const newPhaseData: Record<string, { qty: string, size: string, orderDate: string, targetETA: string, actualETA: string, status: string, remark: string }> = {}
    const newItemNames: Record<string, string> = {}
    const newLocalItems: Item[] = []

    targetModel.toolingItems.forEach(item => {
      newItemNames[item.id] = item.name || ""
      
      const phasesCopy = [...item.phases]
      const requiredPhases = ["MST", "EXTREME", "FSR"]
      
      requiredPhases.forEach(pt => {
        let phase = phasesCopy.find(p => p.phaseType === pt)
        if (!phase) {
          phase = {
            id: `virtual-phase-${item.id}-${pt}`,
            phaseType: pt,
            qty: null, size: null, orderDate: null, targetETA: null, actualETA: null, status: "ON PROCESS", remark: null
          }
          phasesCopy.push(phase)
        }
        
        newPhaseData[phase.id] = {
          qty: phase.qty || "",
          size: phase.size || "",
          orderDate: formatDateForInput(phase.orderDate),
          targetETA: formatDateForInput(phase.targetETA),
          actualETA: formatDateForInput(phase.actualETA),
          status: phase.status,
          remark: phase.remark ?? item.remark ?? "",
        }
      })
      
      newLocalItems.push({ ...item, phases: phasesCopy })
    })
    
    setLocalItems(newLocalItems)
    setPhaseData(newPhaseData)
    setItemNames(newItemNames)
    setNewItemsList([]) // reset new items
    setDeletedItemsList([]) // reset deleted items

    const bottomIds = targetModel.toolingItems.filter(i => i.category === "BOTTOM TOOLING").map(i => i.id)
    const assemblyIds = targetModel.toolingItems.filter(i => i.category === "ASSEMBLY TOOLING").map(i => i.id)
    setOrderedItemIds({
      "BOTTOM TOOLING": bottomIds,
      "ASSEMBLY TOOLING": assemblyIds
    })
  }, [])

  // Reset edit mode when switching to a different model
  useEffect(() => {
    setIsEditing(false)
  }, [model?.id])

  // Initialize state when model data changes
  useEffect(() => {
    if (model) {
      initializeFromModel(model)
    }
  }, [model, initializeFromModel])

  if (!model || !isOpen) return null

  const handleAddNewItem = (category: string) => {
    const timestamp = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`
    const newItemId = `new-item-${timestamp}`
    const newPhases = ["MST", "EXTREME", "FSR"].map(pt => ({
      id: `new-phase-${pt}-${timestamp}`,
      phaseType: pt,
      qty: null, size: null, orderDate: null, targetETA: null, actualETA: null, status: "ON PROCESS", remark: null
    }))
    
    const newItem: Item = {
      id: newItemId,
      category,
      name: "",
      remark: null,
      phases: newPhases as Phase[]
    }

    setNewItemsList(prev => [...prev, newItem])
    
    setOrderedItemIds(prev => ({
      ...prev,
      [category]: [...(prev[category] || []), newItemId]
    }))
    
    setItemNames(prev => ({ ...prev, [newItemId]: "" }))
    
    const newPhaseState: Record<string, { qty: string, size: string, orderDate: string, targetETA: string, actualETA: string, status: string, remark: string }> = {}
    newPhases.forEach(p => {
      newPhaseState[p.id] = {
        qty: "", size: "", orderDate: "", targetETA: "", actualETA: "", status: "ON PROCESS", remark: ""
      }
    })
    
    setPhaseData(prev => ({ ...prev, ...newPhaseState }))
  }

  const handlePhaseChange = (phaseId: string, field: string, value: string) => {
    setPhaseData(prev => ({
      ...prev,
      [phaseId]: {
        ...prev[phaseId],
        [field]: value
      }
    }))
  }

  const handleItemNameChange = (itemId: string, value: string) => {
    setItemNames(prev => ({
      ...prev,
      [itemId]: value
    }))
  }

  const handleDeleteItem = (itemId: string) => {
    if (itemId.startsWith("new-item-")) {
      setNewItemsList(prev => prev.filter(i => i.id !== itemId))
    } else {
      setDeletedItemsList(prev => [...prev, itemId])
    }
    setOrderedItemIds(prev => {
      const newMap = { ...prev }
      Object.keys(newMap).forEach(cat => {
        newMap[cat] = newMap[cat].filter(id => id !== itemId)
      })
      return newMap
    })
  }

  const handleSave = () => {
    if (!model) return

    const activeLocalItems = localItems.filter(i => !deletedItemsList.includes(i.id))

    // 1. Validation: check for empty tooling names
    for (const item of activeLocalItems) {
      const name = (itemNames[item.id] ?? item.name ?? "").trim()
      if (!name) {
        alert("Nama tooling tidak boleh kosong. Harap isi semua nama tooling sebelum menyimpan.")
        return
      }
    }
    for (const item of newItemsList) {
      const name = (itemNames[item.id] || "").trim()
      if (!name) {
        alert("Nama tooling baru tidak boleh kosong. Harap isi nama tooling sebelum menyimpan.")
        return
      }
    }

    // 2. Validation: check for duplicate names within the same category
    const categoryMap = new Map<string, Set<string>>()

    for (const item of activeLocalItems) {
      const cat = item.category
      const rawName = itemNames[item.id] ?? item.name ?? ""
      const lowerName = rawName.trim().toLowerCase()
      if (!categoryMap.has(cat)) {
        categoryMap.set(cat, new Set())
      }
      const set = categoryMap.get(cat)!
      if (set.has(lowerName)) {
        alert(`Nama tooling "${rawName.trim()}" duplikat pada kategori ${cat}. Setiap tooling harus memiliki nama yang unik dalam kategorinya.`)
        return
      }
      set.add(lowerName)
    }

    for (const item of newItemsList) {
      const cat = item.category
      const rawName = itemNames[item.id] || ""
      const lowerName = rawName.trim().toLowerCase()
      if (!categoryMap.has(cat)) {
        categoryMap.set(cat, new Set())
      }
      const set = categoryMap.get(cat)!
      if (set.has(lowerName)) {
        alert(`Nama tooling "${rawName.trim()}" duplikat pada kategori ${cat}. Setiap tooling harus memiliki nama yang unik dalam kategorinya.`)
        return
      }
      set.add(lowerName)
    }

    // 3. Construct payload (excluding deleted items from items array)
    const payload = {
      phases: Object.entries(phaseData)
        .filter(([id]) => !id.startsWith("new-phase-"))
        .map(([id, data]) => ({
          id,
          qty: data.qty?.trim() || null,
          size: data.size?.trim() || null,
          orderDate: data.orderDate || null,
          targetETA: data.targetETA || null,
          actualETA: data.actualETA || null,
          status: data.status,
          remark: data.remark?.trim() || null,
        })),
      items: activeLocalItems.map((item) => {
        let sortOrder = 0;
        for (const ids of Object.values(orderedItemIds)) {
          const idx = ids.indexOf(item.id)
          if (idx !== -1) sortOrder = idx
        }
        return {
          id: item.id,
          category: item.category,
          name: (itemNames[item.id] ?? item.name).trim(),
          sortOrder,
          phases: item.phases.map(p => ({
            phaseType: p.phaseType,
            qty: phaseData[p.id]?.qty?.trim() || null,
            size: phaseData[p.id]?.size?.trim() || null,
            orderDate: phaseData[p.id]?.orderDate || null,
            targetETA: phaseData[p.id]?.targetETA || null,
            actualETA: phaseData[p.id]?.actualETA || null,
            status: phaseData[p.id]?.status || "ON PROCESS",
            remark: phaseData[p.id]?.remark?.trim() || null,
          }))
        }
      }),
      newItems: newItemsList.map(ni => {
        let sortOrder = 0;
        for (const ids of Object.values(orderedItemIds)) {
          const idx = ids.indexOf(ni.id)
          if (idx !== -1) sortOrder = idx
        }
        return {
          category: ni.category,
          name: (itemNames[ni.id] || "").trim(),
          sortOrder,
          phases: ni.phases.map(p => ({
            phaseType: p.phaseType,
            qty: phaseData[p.id]?.qty?.trim() || null,
            size: phaseData[p.id]?.size?.trim() || null,
            orderDate: phaseData[p.id]?.orderDate || null,
            targetETA: phaseData[p.id]?.targetETA || null,
            actualETA: phaseData[p.id]?.actualETA || null,
            status: phaseData[p.id]?.status || "ON PROCESS",
            remark: phaseData[p.id]?.remark?.trim() || null,
          }))
        }
      }),
      deletedItemIds: deletedItemsList
    }

    startTransition(async () => {
      const res = await updateModelToolingAction(model.id, payload)
      if (res.success) {
        setIsEditing(false)
        if (onSaved) {
          onSaved()
        } else {
          onClose()
        }
      } else {
        alert(res.message)
      }
    })
  }

  const renderTable = (category: string, phaseType: string) => {
    const combinedItems = [...localItems, ...newItemsList]
    const currentOrderedIds = orderedItemIds[category] || []
    const items = currentOrderedIds
      .filter(id => !deletedItemsList.includes(id))
      .map(id => combinedItems.find(i => i.id === id))
      .filter((i): i is Item => i !== undefined)

    const today = startOfDay(new Date())

    return (
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={(e) => handleDragEnd(e, category)}
      >
        <div className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-semibold text-base">{category}</h3>
            {!viewOnly && (
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => handleAddNewItem(category)}
                className="h-8 gap-1 text-xs text-slate-600"
              >
                <Plus className="w-3 h-3" />
                Tambah Baris
              </Button>
            )}
          </div>
          <div className="rounded-md border bg-white overflow-x-auto shadow-sm">
          <Table className="text-xs sm:text-sm">
            <TableHeader className="bg-slate-50">
              <TableRow>
                {!viewOnly && <TableHead className="w-[30px]"></TableHead>}
                <TableHead className="w-[200px]">Tooling Name</TableHead>
                <TableHead>Qty</TableHead>
                <TableHead>Size</TableHead>
                <TableHead>Order Date</TableHead>
                <TableHead>Target ETA</TableHead>
                <TableHead>Actual ETA</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Remark</TableHead>
                {!viewOnly && <TableHead className="w-[50px] text-center">Hapus</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              <SortableContext items={items.map(i => i.id)} strategy={verticalListSortingStrategy}>
                {items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={viewOnly ? 8 : 10} className="text-center text-slate-500 py-6">
                    Belum ada data untuk kategori ini.
                  </TableCell>
                </TableRow>
              ) : items.map((item) => {
                const phase = item.phases.find((p) => p.phaseType === phaseType)
                if (!phase) return null

                const currentPhase = phaseData[phase.id]
                if (!currentPhase) return null // still initializing

                const currentRemark = currentPhase.remark ?? ""
                const currentName = itemNames[item.id] ?? item.name

                const isOverdue =
                  currentPhase.status === "ON PROCESS" &&
                  currentPhase.targetETA &&
                  isBefore(startOfDay(new Date(currentPhase.targetETA)), today)

                return (
                  <SortableRow key={item.id} id={item.id} className={isOverdue ? "bg-red-50/50 hover:bg-red-50" : ""}>
                    {!viewOnly && (
                      <TableCell className="px-1 text-center">
                        <SortableDragHandle />
                      </TableCell>
                    )}
                    <TableCell className="font-medium min-w-[200px]">
                      {viewOnly ? (
                        <span className="text-slate-900">{currentName || "-"}</span>
                      ) : (
                        <Input 
                          value={currentName}
                          onChange={(e) => handleItemNameChange(item.id, e.target.value)}
                          className="w-full h-8 text-xs sm:text-sm font-medium"
                          placeholder="Tooling Name..."
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      {viewOnly ? (
                        <span className="text-slate-600">{currentPhase.qty || "-"}</span>
                      ) : (
                        <Input 
                          value={currentPhase.qty} 
                          onChange={(e) => handlePhaseChange(phase.id, "qty", e.target.value)}
                          className="w-20 h-8" 
                          placeholder="e.g. 1 SET"
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      {viewOnly ? (
                        <span className="text-slate-600">{currentPhase.size || "-"}</span>
                      ) : (
                        <Input 
                          value={currentPhase.size} 
                          onChange={(e) => handlePhaseChange(phase.id, "size", e.target.value)}
                          className="w-24 h-8" 
                          placeholder="Size..."
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      {viewOnly ? (
                        <span className="text-slate-600">{formatDateForDisplay(currentPhase.orderDate)}</span>
                      ) : (
                        <Input 
                          type="date"
                          value={currentPhase.orderDate}
                          onChange={(e) => handlePhaseChange(phase.id, "orderDate", e.target.value)}
                          className="w-[130px] h-8"
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      {viewOnly ? (
                        <span className={`text-slate-600 font-medium ${isOverdue ? "text-red-600" : ""}`}>
                          {formatDateForDisplay(currentPhase.targetETA)}
                        </span>
                      ) : (
                        <Input 
                          type="date"
                          value={currentPhase.targetETA}
                          onChange={(e) => handlePhaseChange(phase.id, "targetETA", e.target.value)}
                          className={`w-[130px] h-8 ${isOverdue ? "border-red-500 text-red-600 focus-visible:ring-red-500" : ""}`}
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      {viewOnly ? (
                        <span className="text-slate-600">{formatDateForDisplay(currentPhase.actualETA)}</span>
                      ) : (
                        <Input 
                          type="date"
                          value={currentPhase.actualETA}
                          onChange={(e) => handlePhaseChange(phase.id, "actualETA", e.target.value)}
                          className="w-[130px] h-8"
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      {viewOnly ? (
                        <StatusBadge status={currentPhase.status} />
                      ) : (
                        <Select
                          value={currentPhase.status}
                          onValueChange={(val) => { if (val) handlePhaseChange(phase.id, "status", val) }}
                        >
                          <SelectTrigger className="h-8 w-[140px]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="VERIFIED"><StatusBadge status="VERIFIED" /></SelectItem>
                            <SelectItem value="EXISTING"><StatusBadge status="EXISTING" /></SelectItem>
                            <SelectItem value="ON PROCESS"><StatusBadge status="ON PROCESS" /></SelectItem>
                            <SelectItem value="NOT USE"><StatusBadge status="NOT USE" /></SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    </TableCell>
                    <TableCell>
                      {viewOnly ? (
                        <span className="text-slate-600 max-w-[200px] truncate block" title={currentRemark || ""}>
                          {currentRemark || "-"}
                        </span>
                      ) : (
                        <Input 
                          value={currentRemark}
                          onChange={(e) => handlePhaseChange(phase.id, "remark", e.target.value)}
                          className="w-[150px] h-8"
                          placeholder="Remark..."
                        />
                      )}
                    </TableCell>
                    {!viewOnly && (
                      <TableCell className="text-center px-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          type="button"
                          onClick={() => handleDeleteItem(item.id)}
                          className="h-8 w-8 text-red-500 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </TableCell>
                    )}
                  </SortableRow>
                )
              })}
              </SortableContext>
            </TableBody>
          </Table>
        </div>
      </div>
    </DndContext>
    )
  }

  return (
    <div className="w-full bg-slate-50 shadow-inner p-6 flex flex-col border-b border-gray-200">
      <div className="flex items-center justify-between mb-6 pb-2 border-b">
        <div>
          <h2 className="text-xl font-semibold flex items-center gap-2 uppercase">
            {viewOnly ? `Detail Checklist: ${model.name}` : `Kelola Checklist: ${model.name}`}
            {!viewOnly && (
              <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 text-xs font-medium normal-case">
                Mode Edit
              </Badge>
            )}
            {isPending && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Last updated: {format(new Date(model.lastUpdated), "dd MMM yyyy, HH:mm")}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {!isReadOnly && (
            <Button
              variant={isEditing ? "secondary" : "outline"}
              size="icon"
              onClick={() => {
                if (isEditing) {
                  initializeFromModel(model)
                  setIsEditing(false)
                } else {
                  setIsEditing(true)
                }
              }}
              title={isEditing ? "Batal Edit (Kembali ke Tampilan Baca)" : "Edit Checklist"}
              className={`rounded-full h-9 w-9 transition-colors ${
                isEditing
                  ? "bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200"
                  : "bg-white text-slate-700 border-slate-300 hover:bg-slate-100 shadow-2xs"
              }`}
            >
              <Pencil className="w-4 h-4" />
            </Button>
          )}
          <Button variant="ghost" size="icon" onClick={onClose} className="rounded-full h-9 w-9" title="Tutup">
            <X className="w-5 h-5 text-slate-500" />
          </Button>
        </div>
      </div>

      <div className="w-full">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid w-full max-w-lg grid-cols-3 mb-6">
            <TabsTrigger value="MST">MST</TabsTrigger>
            <TabsTrigger value="EXTREME">Extreme</TabsTrigger>
            <TabsTrigger value="FSR">FSR</TabsTrigger>
          </TabsList>

          <TabsContent value="MST" className="mt-0">
            {renderTable("BOTTOM TOOLING", "MST")}
            {renderTable("ASSEMBLY TOOLING", "MST")}
          </TabsContent>

          <TabsContent value="EXTREME" className="mt-0">
            {renderTable("BOTTOM TOOLING", "EXTREME")}
            {renderTable("ASSEMBLY TOOLING", "EXTREME")}
          </TabsContent>

          <TabsContent value="FSR" className="mt-0">
            {renderTable("BOTTOM TOOLING", "FSR")}
            {renderTable("ASSEMBLY TOOLING", "FSR")}
          </TabsContent>
        </Tabs>
      </div>

      {!viewOnly && (
        <div className="pt-6 mt-4 border-t flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              initializeFromModel(model)
              setIsEditing(false)
            }}
            disabled={isPending}
          >
            Batal
          </Button>
          <Button onClick={handleSave} disabled={isPending} className="w-full sm:w-auto gap-2">
            {isPending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
            Simpan Semua Perubahan
          </Button>
        </div>
      )}
    </div>
  )
}
