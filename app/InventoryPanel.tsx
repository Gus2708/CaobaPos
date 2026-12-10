import React, { useState, useEffect, useMemo, memo, useCallback } from 'react';
import { View, StyleSheet, TouchableOpacity, TextInput, ScrollView, Platform, KeyboardAvoidingView, RefreshControl, Animated, ActivityIndicator } from 'react-native';
import { useDeviceSize } from '../hooks/useDeviceSize';

import { FlashList } from '@shopify/flash-list';
import { SkeletonItem } from '../components/SkeletonItem';
import { Badge } from '../components/Badge';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeaderHeight } from '../hooks/useHeaderInsets';
import { Image } from 'expo-image';
import { Text } from '../components/Text';
import { CachedImage } from '../components/CachedImage';
import { useInfiniteQuery, useMutation, useQueryClient, InfiniteData } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { supabase } from '../lib/supabase';
import { Product, useSettingsStore } from '../store/cartStore';
import { FontNames } from '../lib/fontNames';
import { pickFromCamera, pickFromGallery, uploadProductImage, deleteProductImage } from '../lib/imageUpload';
import { Icon } from '../components/Icon';
import { ImagePickerModal } from '../components/ImagePickerModal';
import { useToast } from '../components/Toast';
import { tokens } from '../lib/designTokens';
import { scale, verticalScale, moderateScale } from '../lib/responsive';
import { formatUsd, parseAmount } from '../lib/money';
import { showDialog } from '../lib/dialog';
import { useCategories } from '../hooks/useProducts';
import { globalScrollY, headerTranslateY } from '../store/uiStore';
import { BrandMark } from '../components/BrandMark';
import { isDemoActive, useDemoStore } from '../store/demoStore';
import { getIsOnline } from '../lib/networkStatus';
import { enqueueOfflineItem } from '../lib/offlineQueue';
import { getCachedProducts, saveCachedProducts } from '../lib/offlineCache';

// Create animated component at module level to avoid remount on every render
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList) as any;

interface EditState {
  id: string;
  name: string;
  price: string;
  cost: string;
  stock: string;
  categories: string[];
  barcode: string;
  image_url?: string;
  newImageUri?: string;
}

interface NewProductState {
  name: string;
  price: string;
  cost: string;
  stock: string;
  categories: string[];
  barcode: string;
  imageUri?: string;
}


const ProductItem = memo(({ 
  item, 
  isEditing, 
  readOnly, 
  isPending, 
  categories, 
  onStartEdit, 
  onCancelEdit, 
  onSaveEdit, 
  onDelete, 
  onPickImage, 
  onToggleCategory,
  setEditing,
  isAddingQuickCat,
  setIsAddingQuickCat,
  quickCatText,
  setQuickCatText,
  handleQuickAdd
}: { 
  item: Product; 
  isEditing: boolean; 
  readOnly: boolean;
  isPending: boolean;
  categories: string[];
  onStartEdit: (p: Product) => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onDelete: (id: string, name: string, url?: string) => void;
  onPickImage: (t: 'new' | 'edit') => void;
  onToggleCategory: (cat: string) => void;
  setEditing: (s: any) => void;
  isAddingQuickCat: string | null;
  setIsAddingQuickCat: (s: any) => void;
  quickCatText: string;
  setQuickCatText: (s: string) => void;
  handleQuickAdd: (t: 'new' | 'edit') => void;
}) => {
  if (isEditing && !readOnly) {
    const editState = item as unknown as EditState;
    return (
      <View style={styles.editCard} testID="edit-card">
        <LinearGradient
          colors={['rgba(255, 255, 255, 0.05)', 'rgba(255, 255, 255, 0.02)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
          testID="edit-card-backdrop"
        />
        
        <TouchableOpacity 
          style={styles.closeEditBtn} 
          onPress={onCancelEdit}
          activeOpacity={0.7}
          accessibilityLabel="Cerrar edición"
        >
          <Icon name="close" size={24} color={tokens.colors.textMuted} />
        </TouchableOpacity>

        <TouchableOpacity style={[styles.imagePickerCard, { marginTop: verticalScale(52) }]} onPress={() => onPickImage('edit')} activeOpacity={0.85}>
          <View style={styles.imagePickerThumb}>
            {editState.newImageUri || editState.image_url ? (
              <CachedImage
                remoteUri={(editState.newImageUri || editState.image_url) as string}
                style={styles.imagePickerThumbImg}
                contentFit="cover"
              />
            ) : (
              <View style={styles.imagePickerThumbEmpty}>
                <Icon name="image" size={28} color={tokens.colors.mahogany} />
              </View>
            )}
            <View style={styles.imagePickerCamBadge}>
              <Icon name="camera" size={12} color="#FFF" />
            </View>
          </View>
          <View style={styles.imagePickerInfo}>
            <Text style={styles.imagePickerLabel}>Foto del producto</Text>
            <Text style={styles.imagePickerSub}>
              {editState.newImageUri ? 'Nueva foto seleccionada ✓' : editState.image_url ? 'Toca para cambiar imagen' : 'Toca para agregar imagen'}
            </Text>
          </View>
          <View style={styles.imagePickerArrow}>
            <Icon name="chevron-right" size={18} color={tokens.colors.textMuted} />
          </View>
        </TouchableOpacity>

        <View>
          <Text style={styles.inputLabel}>Nombre</Text>
          <TextInput
            style={styles.input}
            value={editState.name}
            onChangeText={(v) => setEditing((e: any) => e ? { ...e, name: v } : null)}
            placeholder="Nombre del producto"
            placeholderTextColor={tokens.colors.textDim}
            testID="edit-input-name"
          />
        </View>
        <View style={styles.row}>
          <View style={[styles.flex1, styles.formSection]}>
            <Text style={styles.inputLabel}>Precio Venta</Text>
            <TextInput
              style={styles.input}
              value={editState.price}
              onChangeText={(v) => setEditing((e: any) => e ? { ...e, price: v } : null)}
              placeholder="0.00"
              placeholderTextColor="#6A6A72"
              keyboardType="decimal-pad"
              testID="edit-input-price"
            />
          </View>
          <View style={[styles.flex1, styles.formSection]}>
            <Text style={styles.inputLabel}>Costo</Text>
            <TextInput
              style={styles.input}
              value={editState.cost}
              onChangeText={(v) => setEditing((e: any) => e ? { ...e, cost: v } : null)}
              placeholder="0.00"
              placeholderTextColor="#6A6A72"
              keyboardType="decimal-pad"
              testID="edit-input-cost"
            />
          </View>
          <View style={[styles.flex1, styles.formSection]}>
            <Text style={styles.inputLabel}>Stock</Text>
            <TextInput
              style={styles.input}
              value={editState.stock}
              onChangeText={(v) => setEditing((e: any) => e ? { ...e, stock: v } : null)}
              placeholder="0"
              placeholderTextColor="#6A6A72"
              keyboardType="number-pad"
            />
          </View>
        </View>
        <View>
          <Text style={styles.inputLabel}>Código de barras</Text>
          <TextInput
            style={styles.input}
            value={editState.barcode}
            onChangeText={(v) => setEditing((e: any) => e ? { ...e, barcode: v } : null)}
            placeholder="Opcional"
            placeholderTextColor="#6A6A72"
            testID="edit-input-barcode"
          />
        </View>
        <Text style={styles.inputLabel}>Categorías</Text>
        <View style={styles.catRow}>
          {categories.map((cat) => (
            <TouchableOpacity
              key={cat}
              style={[styles.catBtn, editState.categories.includes(cat) && styles.catActive]}
              onPress={() => onToggleCategory(cat)}
              activeOpacity={0.7}
            >
              {editState.categories.includes(cat) && (
                <LinearGradient
                  colors={['rgba(205, 155, 70, 0.3)', 'rgba(205, 155, 70, 0.15)']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                  pointerEvents="none"
                />
              )}
              <Text style={[styles.catText, editState.categories.includes(cat) && styles.catTextActive]}>
                {cat}
              </Text>
            </TouchableOpacity>
          ))}
          
          {isAddingQuickCat === 'edit' ? (
            <View style={styles.quickAddContainer}>
              <TextInput
                style={styles.quickAddInput}
                placeholder="Categoría..."
                placeholderTextColor={tokens.colors.textDim}
                value={quickCatText}
                onChangeText={setQuickCatText}
                autoFocus
                onSubmitEditing={() => handleQuickAdd('edit')}
              />
              <TouchableOpacity onPress={() => handleQuickAdd('edit')} style={styles.quickAddActionBtn}>
                <Icon name="check" size={18} color={tokens.colors.sage} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setIsAddingQuickCat(null)} style={styles.quickAddActionBtn}>
                <Icon name="close" size={18} color={tokens.colors.coral} />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity style={styles.quickAddToggle} onPress={() => setIsAddingQuickCat('edit')}>
              <Icon name="plus" size={16} color={tokens.colors.mahogany} />
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.editActions}>
          <TouchableOpacity
            style={[styles.saveBtn, isPending && styles.btnDisabled]}
            onPress={onSaveEdit}
            disabled={isPending}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Guardar Cambios"
          >
            <LinearGradient
              colors={[tokens.colors.mahogany, tokens.colors.mahoganyDark]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            <Icon name={isPending ? 'loader' : 'check'} size={18} color="#FFFFFF" />
            <Text style={styles.saveBtnText}>
              {isPending ? 'Guardando...' : 'Guardar Cambios'}
            </Text>
          </TouchableOpacity>

          <View style={styles.editSecondaryRow}>
            <TouchableOpacity
              style={[styles.cancelBtnOutline, styles.flex1]}
              onPress={onCancelEdit}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Cancelar edición"
            >
              <Icon name="close" size={16} color={tokens.colors.textMuted} />
              <Text style={styles.cancelBtnOutlineText}>Cancelar</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.deleteBtnOutline, styles.flex1]}
              onPress={() => onDelete(item.id, item.name, item.image_url)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Eliminar producto"
            >
              <Icon name="trash" size={16} color={tokens.colors.coral} />
              <Text style={styles.deleteBtnOutlineText}>Eliminar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }

  return (
    <TouchableOpacity 
      style={styles.listItemWrapper} 
      onPress={() => {
        if (!readOnly) onStartEdit(item);
      }}
      disabled={readOnly}
      activeOpacity={readOnly ? 1 : 0.7}
      accessibilityRole="button"
      accessibilityLabel={readOnly ? item.name : `Editar ${item.name}`}
    >
      <View style={styles.item}>
        <View style={styles.itemMainRow}>
          <View style={styles.itemImageCircle}>
            {item.image_url ? (
              <CachedImage 
                remoteUri={item.image_url} 
                style={styles.thumbImage} 
                contentFit="cover" 
              />
            ) : (
              <View style={[styles.thumbPlaceholder, { backgroundColor: tokens.colors.mahoganyDim }]}>
                <BrandMark motif="flor2" style={styles.thumbPlaceholderFlorWatermark} />
                <Text style={[styles.thumbPlaceholderText, { color: tokens.colors.mahogany }]}>
                  {item.name.charAt(0).toUpperCase()}
                </Text>
              </View>
            )}
          </View>
          
          <View style={styles.itemInfo}>
            <Text style={styles.itemName} numberOfLines={1}>{item.name}</Text>
            <View style={styles.itemMeta}>
              <Text style={styles.itemPrice}>{formatUsd(Number(item.price))}</Text>
              <View style={[styles.stockDotRow, { backgroundColor: item.stock_quantity < 10 ? tokens.colors.coralDim : 'rgba(255,255,255,0.05)', borderColor: item.stock_quantity < 10 ? tokens.colors.coralDim : 'rgba(255,255,255,0.1)' }]}>
                 <View style={[styles.stockDot, { backgroundColor: item.stock_quantity < 10 ? tokens.colors.coral : tokens.colors.sage }]} />
                 <Text style={[styles.itemStockText, { color: item.stock_quantity < 10 ? tokens.colors.coral : tokens.colors.textSecondary }]}>{item.stock_quantity} uds</Text>
              </View>
            </View>
          </View>

          {!readOnly && (
            <View style={styles.itemChevron}>
              <Icon name="chevron-right" size={20} color={tokens.colors.textMuted} />
            </View>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
});

export const InventoryPanel = memo(function InventoryPanel({ 
  readOnly = false,
  onSuccess 
}: { 
  readOnly?: boolean;
  onSuccess?: () => void;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<EditState | null>(null);
  const [newProduct, setNewProduct] = useState<NewProductState>({ name: '', price: '', cost: '', stock: '', categories: [], barcode: '' });
  const [showAddForm, setShowAddForm] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [showImagePicker, setShowImagePicker] = useState(false);
  const [imagePickerTarget, setImagePickerTarget] = useState<'new' | 'edit'>('new');
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [isAddingQuickCat, setIsAddingQuickCat] = useState<'new' | 'edit' | null>(null);
  const [quickCatText, setQuickCatText] = useState('');
  
  const { width } = useDeviceSize();
  const isMobile = width < 768;
  const HEADER_HEIGHT = useHeaderHeight();
  const TOTAL_NAV_HEIGHT = HEADER_HEIGHT;
  const hideOffset = TOTAL_NAV_HEIGHT;

  // Use the new hook to fetch and sync categories from Supabase
  useCategories();

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const categories = useSettingsStore((state) => state.categories);
  const addCategory = useSettingsStore((state) => state.addCategory);
  const removeCategory = useSettingsStore((state) => state.removeCategory);

  const PAGE_SIZE = 25;
  const isDemoMode = useDemoStore((s) => s.isDemoMode);

  const { 
    data, 
    isLoading, 
    isError, 
    refetch, 
    fetchNextPage, 
    hasNextPage, 
    isFetchingNextPage 
  } = useInfiniteQuery({
    queryKey: ['inventory-products', isDemoMode],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      if (isDemoActive()) {
        const state = useDemoStore.getState();
        const list = state.demoProducts;
        const startIdx = (pageParam as number) * PAGE_SIZE;
        return list.slice(startIdx, startIdx + PAGE_SIZE);
      }

      if (!getIsOnline()) {
        const cached = await getCachedProducts();
        const active = cached.filter((p) => p.is_active !== false);
        const startIdx = (pageParam as number) * PAGE_SIZE;
        return active.slice(startIdx, startIdx + PAGE_SIZE);
      }

      const { data, error } = await supabase
        .from('products')
        .select(`
          *,
          product_categories (
            category:categories(name)
          )
        `)
        .eq('is_active', true)
        .order('name')
        .range(pageParam * PAGE_SIZE, (pageParam + 1) * PAGE_SIZE - 1);
      
      if (error) throw error;
      
      return (data || []).map(p => ({
        ...p,
        categories: p.product_categories?.map((pc: any) => pc.category?.name).filter(Boolean) || []
      }));
    },
    getNextPageParam: (lastPage, allPages) => {
      return lastPage.length === PAGE_SIZE ? allPages.length : undefined;
    },
  });

  const products = useMemo(() => data?.pages.flat() ?? [], [data]);

  const filteredProducts = useMemo(() => {
    if (!products) return [];
    if (!debouncedSearch.trim()) return products;
    const s = debouncedSearch.toLowerCase();
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(s) ||
        p.categories.some((c: string) => c.toLowerCase().includes(s)) ||
        p.barcode?.toLowerCase().includes(s)
    );
  }, [products, debouncedSearch]);

  const updateMutation = useMutation({
    mutationFn: async (item: EditState) => {
      if (isDemoActive()) {
        return useDemoStore.getState().simulateUpdateProduct(item.id, {
          name: item.name,
          price: Math.max(0, parseAmount(item.price)),
          cost: Math.max(0, parseAmount(item.cost)),
          stock_quantity: parseInt(item.stock, 10) || 0,
          categories: item.categories,
          barcode: item.barcode || undefined,
        });
      }

      if (!getIsOnline()) {
        const updates: Record<string, any> = {
          name: item.name,
          price: Math.max(0, parseAmount(item.price)),
          cost: Math.max(0, parseAmount(item.cost)),
          stock_quantity: parseInt(item.stock, 10) || 0,
          category: item.categories[0] || null,
        };
        if (item.barcode) updates.barcode = item.barcode;
        await enqueueOfflineItem('UPDATE_PRODUCT', { id: item.id, updates });
        const cached = await getCachedProducts();
        const existing = cached.find((p) => p.id === item.id);
        await saveCachedProducts(
          cached.map((p) =>
            p.id === item.id ? { ...p, ...updates, categories: item.categories } : p
          )
        );
        return existing ? ({ ...existing, ...updates, categories: item.categories } as Product) : null;
      }

      if (item.barcode) {
        const { data: duplicateData } = await supabase
          .from('products')
          .select('id, name')
          .eq('barcode', item.barcode)
          .neq('id', item.id)
          .eq('is_active', true)
          .maybeSingle();
        
        if (duplicateData) {
          throw new Error(`El código ${item.barcode} ya lo tiene "${duplicateData.name}"`);
        }
      }

      // Upsert categories first (so we have all IDs), then sync the links table.
      // We don't trust DELETE-then-INSERT because RLS on product_categories may
      // silently drop the DELETE, leaving stale rows that collide on PK insert.
      let desiredCatIds: string[] = [];
      if (item.categories.length > 0) {
        const normalizedCats = item.categories.map(c => ({ name: c.toLowerCase().trim() }));
        const { error: upsertError } = await supabase
          .from('categories')
          .upsert(normalizedCats, { onConflict: 'name' });
        if (upsertError) throw upsertError;

        const catNames = normalizedCats.map(c => c.name);
        const { data: catRows, error: catFetchError } = await supabase
          .from('categories')
          .select('id')
          .in('name', catNames);
        if (catFetchError) throw catFetchError;
        desiredCatIds = (catRows ?? []).map(c => c.id);
      }

      // Diff existing links vs desired set, then add/remove only what's needed.
      const { data: existingLinks } = await supabase
        .from('product_categories')
        .select('category_id')
        .eq('product_id', item.id);
      const existingCatIds = new Set((existingLinks ?? []).map(l => l.category_id));
      const desiredSet = new Set(desiredCatIds);

      const toRemove = [...existingCatIds].filter(id => !desiredSet.has(id));
      const toAdd = desiredCatIds.filter(id => !existingCatIds.has(id));

      if (toRemove.length > 0) {
        const { error: rmError } = await supabase
          .from('product_categories')
          .delete()
          .eq('product_id', item.id)
          .in('category_id', toRemove);
        if (rmError) console.warn('[Update] Could not remove old categories:', rmError.message);
      }

      if (toAdd.length > 0) {
        // Use upsert with ignoreDuplicates so a stale row left by a failed
        // delete doesn't crash us with a duplicate-key violation.
        const { error: linkError } = await supabase
          .from('product_categories')
          .upsert(
            toAdd.map(cid => ({ product_id: item.id, category_id: cid })),
            { onConflict: 'product_id,category_id', ignoreDuplicates: true }
          );
        if (linkError) throw linkError;
      }

      const updates: Record<string, any> = {
        name: item.name,
        price: Math.max(0, parseAmount(item.price)),
        cost: Math.max(0, parseAmount(item.cost)),
        stock_quantity: parseInt(item.stock, 10) || 0,
        category: item.categories[0] || null,
      };
      
      if (item.barcode) {
        updates.barcode = item.barcode;
      }

      if (item.newImageUri) {
        const imageUrl = await uploadProductImage(item.newImageUri, item.id);
        if (imageUrl) {
          // If we had an old image, delete it from storage
          if (item.image_url) {
            await deleteProductImage(item.image_url);
          }
          updates.image_url = imageUrl;
        }
      }

      const { data: updatedRow, error } = await supabase
        .from('products')
        .update(updates)
        .eq('id', item.id)
        .select('*')
        .maybeSingle();
      if (error) throw error;
      if (!updatedRow) {
        throw new Error('No se pudo actualizar el producto. Verifica que tengas permisos de administrador.');
      }
      return { ...updatedRow, categories: item.categories } as Product;
    },
    onSuccess: (updatedProduct) => {
      if (updatedProduct) {
        queryClient.setQueryData<InfiniteData<Product[]>>(
          ['inventory-products', isDemoMode],
          (old) => {
            if (!old) return old;
            return {
              ...old,
              pages: old.pages.map((page) =>
                page.map((p) => (p.id === updatedProduct.id ? { ...p, ...updatedProduct } : p))
              ),
            };
          }
        );
      }
      queryClient.invalidateQueries({ queryKey: ['inventory-products'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', 'products'] });
      setEditing(null);
      showToast('Producto actualizado', 'success');
      onSuccess?.();
    },
    onError: (error: any) => {
      console.error('Update Error:', error);
      showToast(error.message || 'No se pudo actualizar', 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async ({ id, imageUrl }: { id: string; imageUrl?: string }) => {
      if (isDemoActive()) {
        useDemoStore.getState().simulateDeleteProduct(id);
        return;
      }
      if (!getIsOnline()) {
        await enqueueOfflineItem('DELETE_PRODUCT', { id });
        const cached = await getCachedProducts();
        await saveCachedProducts(cached.filter((p) => p.id !== id));
        return;
      }
      // 1. Soft delete (Archive)
      const { data: deletedRow, error } = await supabase
        .from('products')
        .update({ is_active: false })
        .eq('id', id)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!deletedRow) {
        throw new Error('No se pudo eliminar el producto. Verifica tus permisos de administrador.');
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory-products'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (error: any) => showToast(error?.message || 'No se pudo eliminar', 'error'),
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      if (isDemoActive()) {
        useDemoStore.getState().simulateAddProduct({
          name: newProduct.name,
          price: Math.max(0, parseAmount(newProduct.price)),
          cost: Math.max(0, parseAmount(newProduct.cost)),
          stock_quantity: parseInt(newProduct.stock, 10) || 0,
          barcode: newProduct.barcode || undefined,
          is_active: true,
          categories: newProduct.categories,
        });
        return;
      }

      if (!getIsOnline()) {
        const productPayload = {
          name: newProduct.name,
          price: Math.max(0, parseAmount(newProduct.price)),
          cost: Math.max(0, parseAmount(newProduct.cost)),
          stock_quantity: parseInt(newProduct.stock, 10) || 0,
          barcode: newProduct.barcode || null,
          is_active: true,
          category: newProduct.categories[0]?.toLowerCase() || null,
        };
        await enqueueOfflineItem('CREATE_PRODUCT', {
          product: productPayload,
          categories: newProduct.categories,
        });
        const cached = await getCachedProducts();
        await saveCachedProducts([
          {
            id: `offline-prod-${Date.now()}`,
            ...productPayload,
            barcode: productPayload.barcode || undefined,
            category: productPayload.category || '',
            categories: newProduct.categories,
            created_at: new Date().toISOString(),
          } as Product,
          ...cached,
        ]);
        return;
      }

      if (newProduct.barcode) {
        const { data: duplicateData } = await supabase
          .from('products')
          .select('id, name')
          .eq('barcode', newProduct.barcode)
          .eq('is_active', true)
          .maybeSingle();
          
        if (duplicateData) {
          throw new Error(`El código de barras ${newProduct.barcode} ya pertenece a "${duplicateData.name}"`);
        }
      }

      const { data, error: insertError } = await supabase.from('products').insert({
        name: newProduct.name,
        price: Math.max(0, parseAmount(newProduct.price)),
        cost: Math.max(0, parseAmount(newProduct.cost)),
        stock_quantity: parseInt(newProduct.stock, 10) || 0,
        barcode: newProduct.barcode || null,
        is_active: true,
        category: newProduct.categories[0]?.toLowerCase() || null,
      }).select().single();

      if (insertError) throw insertError;
      if (!data) throw new Error('No se creó el producto');

      if (newProduct.categories.length > 0) {
        const normalizedCats = newProduct.categories.map(c => ({ name: c.toLowerCase().trim() }));
        const { error: upsertError } = await supabase
          .from('categories')
          .upsert(normalizedCats, { onConflict: 'name' });
        if (upsertError) throw upsertError;

        const catNames = normalizedCats.map(c => c.name);
        const { data: catRows, error: catFetchError } = await supabase
          .from('categories')
          .select('id')
          .in('name', catNames);
        if (catFetchError) throw catFetchError;

        if (catRows && catRows.length > 0) {
          // Idempotent link insert — survives stale rows from RLS-blocked deletes
          const { error: linkError } = await supabase
            .from('product_categories')
            .upsert(
              catRows.map(c => ({ product_id: data.id, category_id: c.id })),
              { onConflict: 'product_id,category_id', ignoreDuplicates: true }
            );
          if (linkError) throw linkError;
        }
      }

      if (newProduct.imageUri) {
        const imageUrl = await uploadProductImage(newProduct.imageUri, data.id);
        if (imageUrl) {
          await supabase.from('products').update({ image_url: imageUrl }).eq('id', data.id);
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory-products'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', 'products'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      setNewProduct({ name: '', price: '', cost: '', stock: '', categories: [], barcode: '' });
      setShowAddForm(false);
      showToast('Producto agregado', 'success');
      onSuccess?.();
    },
    onError: (error: any) => {
      console.error('Create Error:', error);
      showToast(error.message || 'No se pudo crear el producto', 'error');
    },
  });

  const syncCategoryMutation = useMutation({
    mutationFn: async (name: string) => {
      if (isDemoActive()) {
        useDemoStore.setState((s) => ({
          demoCategories: Array.from(new Set([...s.demoCategories, name.trim()])),
        }));
        return;
      }

      const { error } = await supabase
        .from('categories')
        .upsert({ name: name.toLowerCase().trim() }, { onConflict: 'name' });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (err: any) => {
      console.error('Category sync error:', err);
      showToast('Error al sincronizar categoría con la base de datos', 'error');
    }
  });

  const handleAddCategory = useCallback(async () => {
    const name = newCategoryName.trim();
    if (!name) return;
    
    // 1. Update local state
    addCategory(name);
    setNewCategoryName('');
    
    // 2. Sync to DB
    syncCategoryMutation.mutate(name);
    
    showToast('Categoría agregada', 'success');
  }, [newCategoryName, addCategory, showToast, syncCategoryMutation]);

  const handleQuickAdd = useCallback(async (target: 'new' | 'edit') => {
    const name = quickCatText.trim();
    if (!name) {
      setIsAddingQuickCat(null);
      return;
    }
    
    if (categories.includes(name)) {
      // If it exists but not selected, just select it
      if (target === 'new') {
        if (!newProduct.categories.includes(name)) {
          setNewProduct(p => ({ ...p, categories: [...p.categories, name] }));
        }
      } else {
        if (editing && !editing.categories.includes(name)) {
          setEditing(e => e ? { ...e, categories: [...e.categories, name] } : null);
        }
      }
      setQuickCatText('');
      setIsAddingQuickCat(null);
      return;
    }

    addCategory(name);
    syncCategoryMutation.mutate(name);
    
    if (target === 'new') {
      setNewProduct(p => ({ ...p, categories: [...p.categories, name] }));
    } else {
      setEditing(e => e ? { ...e, categories: [...e.categories, name] } : null);
    }
    
    setQuickCatText('');
    setIsAddingQuickCat(null);
    showToast('Categoría creada', 'success');
  }, [quickCatText, categories, addCategory, syncCategoryMutation, showToast, newProduct.categories, editing]);

  const handleDeleteCategory = useCallback((cat: string) => {
    showDialog('Eliminar Categoría', `¿Eliminar "${cat}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: () => removeCategory(cat) },
    ]);
  }, [removeCategory]);

  const handleDelete = useCallback((id: string, name: string, imageUrl?: string) => {
    showDialog('Eliminar', `¿Eliminar "${name}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: () => deleteMutation.mutate({ id, imageUrl }) },
    ]);
  }, [deleteMutation]);

  const handlePickImage = useCallback((target: 'new' | 'edit') => {
    setImagePickerTarget(target);
    setShowImagePicker(true);
  }, []);

  const handleCamera = useCallback(async () => {
    const uri = await pickFromCamera();
    if (uri) {
      if (imagePickerTarget === 'new') {
        setNewProduct((p) => ({ ...p, imageUri: uri }));
      } else {
        setEditing((e) => e ? { ...e, newImageUri: uri } : null);
      }
    }
  }, [imagePickerTarget]);

  const handleGallery = useCallback(async () => {
    const uri = await pickFromGallery();
    if (uri) {
      if (imagePickerTarget === 'new') {
        setNewProduct((p) => ({ ...p, imageUri: uri }));
      } else {
        setEditing((e) => e ? { ...e, newImageUri: uri } : null);
      }
    }
  }, [imagePickerTarget]);

  const toggleCategory = useCallback((cat: string, isNew: boolean = false) => {
    if (isNew) {
      setNewProduct((p) => ({
        ...p,
        categories: p.categories.includes(cat)
          ? p.categories.filter((c) => c !== cat)
          : [...p.categories, cat],
      }));
    } else {
      setEditing((e) => e ? {
        ...e,
        categories: e.categories.includes(cat)
          ? e.categories.filter((c) => c !== cat)
          : [...e.categories, cat],
      } : null);
    }
  }, []);

  const startEdit = (product: Product) => {
    if (readOnly) return;
    setEditing({
      id: product.id,
      name: product.name,
      price: String(product.price),
      cost: String(product.cost || 0),
      stock: String(product.stock_quantity),
      categories: product.categories || [],
      barcode: product.barcode || '',
      image_url: product.image_url,
    });
  };

  const saveEdit = () => {
    if (readOnly || !editing) return;
    if (!editing.name.trim()) {
      showToast('El nombre es requerido', 'warning');
      return;
    }
    if (editing.categories.length === 0) {
      showToast('Selecciona al menos una categoría', 'warning');
      return;
    }
    
    // Barcode uniqueness check for edit (exclude current product)
    if (editing.barcode) {
      const duplicate = products.find(p => p.barcode === editing.barcode && p.id !== editing.id);
      if (duplicate) {
        showToast(`El código "${editing.barcode}" ya existe en "${duplicate.name}"`, 'error');
        return;
      }
    }

    updateMutation.mutate(editing);
  };

  const renderItem = useCallback(({ item }: { item: Product }) => {
    const isEditing = editing?.id === item.id;
    // Only pass quickCat state to the item currently being edited.
    // For all other rows the props are empty/stable, so React.memo on
    // ProductItem prevents those rows from re-rendering on every keystroke.
    return (
      <ProductItem
        item={isEditing ? (editing as unknown as Product) : item}
        isEditing={isEditing}
        readOnly={readOnly}
        isPending={updateMutation.isPending}
        categories={categories}
        onStartEdit={startEdit}
        onCancelEdit={() => setEditing(null)}
        onSaveEdit={saveEdit}
        onDelete={handleDelete}
        onPickImage={handlePickImage}
        onToggleCategory={toggleCategory}
        setEditing={setEditing}
        isAddingQuickCat={isEditing ? isAddingQuickCat : null}
        setIsAddingQuickCat={setIsAddingQuickCat}
        quickCatText={isEditing ? quickCatText : ''}
        setQuickCatText={setQuickCatText}
        handleQuickAdd={handleQuickAdd}
      />
    );
  }, [editing, categories, readOnly, updateMutation.isPending, handlePickImage, toggleCategory, startEdit, handleDelete, saveEdit, isAddingQuickCat, quickCatText, handleQuickAdd]);

  // useMemo (not useCallback) so we pass a stable React ELEMENT, not a component.
  // FlashList remounts the header when ListHeaderComponent's function reference
  // changes, which dismisses the keyboard inside the TextInput on every keystroke.
  // With an element, React reconciles by JSX shape and preserves the TextInput.
  const ListHeader = useMemo(() => (
    <View style={{ marginBottom: verticalScale(16) }}>
      <View style={styles.inlineHeader}>
        <View style={styles.headerTitleRow}>
          <Text style={styles.titleMini} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Inventario</Text>
          <BrandMark motif="flor2" style={{ width: scale(18), height: scale(18) }} />
        </View>
        <View style={styles.headerButtonsMini}>
           <TouchableOpacity style={styles.manageCatBtnMini} onPress={() => setShowCategoryManager(!showCategoryManager)}>
            <Icon name="folder" size={16} color={tokens.colors.text} />
            <Text style={styles.manageCatBtnTextMini}>Categorías</Text>
          </TouchableOpacity>
          {!readOnly && (
            <TouchableOpacity 
              style={styles.addBtnMini} 
              onPress={() => setShowAddForm(!showAddForm)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={showAddForm ? "Cerrar formulario de agregar" : "Agregar nuevo producto"}
            >
              <LinearGradient
                colors={showAddForm ? [tokens.colors.coral, tokens.colors.coral] : [tokens.colors.mahogany, tokens.colors.mahoganyDark]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
              <Icon name={showAddForm ? 'close' : 'plus'} size={14} color="#FFF" />
              <Text style={styles.addBtnTextMini}>{showAddForm ? 'Cerrar' : 'Nuevo'}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {showCategoryManager && (

        <View style={styles.categoryManager}>
          <LinearGradient
            colors={['rgba(255, 255, 255, 0.05)', 'rgba(255, 255, 255, 0.02)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View style={styles.categoryManagerHeader}>
            <View style={styles.managerTitleRow}>
              <View style={styles.managerIconCircle}>
                <Icon name="folder" size={20} color={tokens.colors.mahogany} />
              </View>
              <Text style={styles.categoryManagerTitle}>Categorías</Text>
            </View>
            <TouchableOpacity onPress={() => setShowCategoryManager(false)} style={styles.closeManagerBtn}>
              <Icon name="close" size={20} color={tokens.colors.textMuted} />
            </TouchableOpacity>
          </View>
          <View style={styles.addCategoryRow}>
            <TextInput
              style={styles.addCategoryInput}
              placeholder="Nueva categoría..."
              placeholderTextColor="#6A6A72"
              value={newCategoryName}
              onChangeText={setNewCategoryName}
            />
            <TouchableOpacity style={styles.addCategoryBtn} onPress={handleAddCategory}>
              <Icon name="plus" size={24} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          <View style={styles.catRow}>
            {categories.map((cat) => (
              <Badge 
                key={cat} 
                variant="neutral" 
                style={styles.catManageBadge}
              >
                <View style={styles.catManageContent}>
                  <Text style={styles.catManageText}>{cat}</Text>
                   <TouchableOpacity onPress={() => handleDeleteCategory(cat)} style={styles.catDeleteBtn}>
                    <Icon name="close" size={18} color="#C96B6B" />
                  </TouchableOpacity>
                </View>
              </Badge>
            ))}
          </View>
        </View>
      )}

      {showAddForm && !readOnly && (
        <View style={styles.addForm} testID="add-form">
          <LinearGradient
            colors={['rgba(255, 255, 255, 0.05)', 'rgba(255, 255, 255, 0.02)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View style={styles.addFormHeader}>
            <View style={styles.addFormTitleRow}>
              <View style={styles.addFormIconCircle}>
                <Icon name="plus" size={20} color={tokens.colors.mahogany} />
              </View>
              <Text style={styles.formTitle} accessibilityRole="header">Nuevo Producto</Text>
            </View>
          </View>
          
          <TouchableOpacity style={styles.photoPickerCard} onPress={() => handlePickImage('new')} activeOpacity={0.82}>
            {newProduct.imageUri ? (
              <Image
                source={{ uri: newProduct.imageUri }}
                style={styles.photoPickerImg}
                transition={300}
              />
            ) : (
              <View style={styles.photoPickerEmpty}>
                <View style={styles.photoPickerIconRing}>
                  <Icon name="camera" size={26} color={tokens.colors.mahogany} />
                </View>
                <Text style={styles.photoPickerLabel}>Foto del producto</Text>
                <Text style={styles.photoPickerSub}>Toca para agregar una imagen</Text>
              </View>
            )}
          </TouchableOpacity>

          <View style={[styles.formGroup, { marginBottom: verticalScale(14) }]}>
            <Text style={styles.formLabel}>Nombre</Text>
            <TextInput
              style={styles.formInput}
              placeholder="Ej: Café Latte"
              placeholderTextColor={tokens.colors.textDim}
              value={newProduct.name}
              onChangeText={(t) => setNewProduct(p => ({ ...p, name: t }))}
            />
          </View>

          <View style={styles.formRow}>
            <View style={[styles.formGroup, { flex: 1 }]}>
              <Text style={styles.formLabel}>Precio</Text>
              <TextInput
                style={styles.formInput}
                placeholder="0.00"
                placeholderTextColor={tokens.colors.textDim}
                keyboardType="decimal-pad"
                value={newProduct.price}
                onChangeText={(t) => setNewProduct(p => ({ ...p, price: t }))}
              />
            </View>
            <View style={[styles.formGroup, { flex: 1 }]}>
              <Text style={styles.formLabel}>Costo</Text>
              <TextInput
                style={styles.formInput}
                placeholder="0.00"
                placeholderTextColor={tokens.colors.textDim}
                keyboardType="decimal-pad"
                value={newProduct.cost}
                onChangeText={(t) => setNewProduct(p => ({ ...p, cost: t }))}
              />
            </View>
          </View>

          <View style={styles.formRow}>
            <View style={[styles.formGroup, { flex: 0.6 }]}>
              <Text style={styles.formLabel}>Stock</Text>
              <TextInput
                style={styles.formInput}
                placeholder="0"
                placeholderTextColor={tokens.colors.textDim}
                keyboardType="number-pad"
                value={newProduct.stock}
                onChangeText={(t) => setNewProduct(p => ({ ...p, stock: t }))}
              />
            </View>
            <View style={[styles.formGroup, { flex: 1 }]}>
              <Text style={styles.formLabel}>Código de barras</Text>
              <TextInput
                style={styles.formInput}
                placeholder="Opcional"
                placeholderTextColor={tokens.colors.textDim}
                value={newProduct.barcode}
                onChangeText={(t) => setNewProduct(p => ({ ...p, barcode: t }))}
              />
            </View>
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.formLabel}>Categorías</Text>
            <View style={styles.catChipsRow}>
              {categories.map((cat) => {
                const selected = newProduct.categories.includes(cat);
                return (
                  <Badge 
                    key={cat} 
                    variant={selected ? 'mahogany' : 'neutral'}
                    style={styles.catChip}
                  >
                    <TouchableOpacity 
                      onPress={() => toggleCategory(cat, true)}
                      style={styles.catChipTouch}
                    >
                      <Text style={[styles.catChipText, selected && styles.catChipTextSelected]}>
                        {cat}
                      </Text>
                    </TouchableOpacity>
                  </Badge>
                );
              })}
              {isAddingQuickCat === 'new' ? (
                <View style={styles.quickCatRow}>
                  <TextInput
                    style={styles.quickCatInput}
                    placeholder="Nueva"
                    placeholderTextColor={tokens.colors.textDim}
                    value={quickCatText}
                    onChangeText={setQuickCatText}
                    autoFocus
                  />
                  <TouchableOpacity onPress={() => handleQuickAdd('new')} style={styles.quickCatConfirm}>
                    <Icon name="check" size={16} color="#FFF" />
                  </TouchableOpacity>
                </View>
              ) : (
                <Badge variant="neutral" style={styles.catChip}>
                  <TouchableOpacity onPress={() => setIsAddingQuickCat('new')} style={styles.catChipTouch}>
                    <Icon name="plus" size={14} color={tokens.colors.mahogany} />
                    <Text style={[styles.catChipText, { color: tokens.colors.mahogany }]}>Nueva</Text>
                  </TouchableOpacity>
                </Badge>
              )}
            </View>
          </View>

          <View style={styles.formActions}>
            <TouchableOpacity
              style={[styles.saveBtn, (!newProduct.name || !newProduct.price || newProduct.categories.length === 0) && styles.saveBtnDisabled]}
              onPress={() => createMutation.mutate()}
              activeOpacity={0.85}
              disabled={!newProduct.name || !newProduct.price || newProduct.categories.length === 0}
            >
              <LinearGradient
                colors={[tokens.colors.mahogany, tokens.colors.mahoganyDark]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
              <Icon
                name="check"
                size={18}
                color={(!newProduct.name || !newProduct.price || newProduct.categories.length === 0) ? tokens.colors.textDim : '#FFFFFF'}
              />
              <Text style={[styles.saveBtnText, (!newProduct.name || !newProduct.price || newProduct.categories.length === 0) && { color: tokens.colors.textDim }]}>
                {createMutation.isPending ? 'Guardando...' : 'Crear Producto'}
              </Text>
            </TouchableOpacity>

            {/* Secondary Action: Cancelar */}
            <TouchableOpacity
              style={styles.cancelBtnOutline}
              onPress={() => setShowAddForm(false)}
              activeOpacity={0.7}
            >
              <Icon name="close" size={16} color={tokens.colors.textMuted} />
              <Text style={styles.cancelBtnOutlineText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  ), [showCategoryManager, newCategoryName, categories, showAddForm, readOnly, newProduct, createMutation.isPending, isAddingQuickCat, quickCatText, handleAddCategory, handleDeleteCategory, handlePickImage, toggleCategory, handleQuickAdd]);
  return (
    <KeyboardAvoidingView 
      style={{ flex: 1 }} 
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.container}>
        <LinearGradient
          colors={[tokens.colors.bg, tokens.colors.bg]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        


        <Animated.View style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 10,
          backgroundColor: tokens.colors.bg,
          paddingTop: TOTAL_NAV_HEIGHT + verticalScale(16),
          transform: [{
            translateY: headerTranslateY.interpolate({
              inputRange: [-(hideOffset + verticalScale(8)), 0],
              outputRange: [-(hideOffset - verticalScale(4)), 0],
              extrapolate: 'clamp',
            })
          }]
        }}>
          <View style={[styles.searchRow, { 
            paddingHorizontal: scale(16),
            marginBottom: 0,
            paddingBottom: verticalScale(16),
          }]}>
            <View style={styles.searchInputContainer}>
              <Icon name="search" size={20} color={tokens.colors.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Buscar por nombre, código o categoría..."
                placeholderTextColor={tokens.colors.textDim}
                value={search}
                onChangeText={setSearch}
                accessibilityRole="search"
                accessibilityLabel="Buscar productos"
              />
            </View>
            <View style={styles.countContainer}>
              <Badge variant="mahogany">
                {filteredProducts.length}
              </Badge>
            </View>
          </View>
        </Animated.View>

        <AnimatedFlashList
          ListHeaderComponent={ListHeader}
          data={filteredProducts}
          extraData={editing}
          keyExtractor={(item: any) => item.id}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.list, { 
            paddingTop: TOTAL_NAV_HEIGHT + verticalScale(88),
            paddingBottom: verticalScale(32) + insets.bottom 
          }]}
          estimatedItemSize={scale(96)}
          ListEmptyComponent={() => {
            if (isLoading) {
              return (
                <View style={{ gap: verticalScale(12) }}>
                  <SkeletonItem layout="row" count={8} />
                </View>
              );
            }
            if (isError) {
              return (
                <View style={styles.emptyContainer}>
                  <Icon name="exclamation-triangle" size={48} color="#C96B6B" />
                  <Text style={[styles.empty, { color: '#C96B6B' }]}>Error al cargar productos</Text>
                  <TouchableOpacity 
                    style={styles.retryBtn} 
                    onPress={() => refetch()}
                    accessibilityLabel="Reintentar cargar productos"
                    accessibilityRole="button"
                  >
                    <Text style={styles.retryBtnText}>Reintentar</Text>
                  </TouchableOpacity>
                </View>
              );
            }
            return <Text style={styles.empty}>Sin productos</Text>;
          }}
          onEndReached={() => {
            if (hasNextPage && !isFetchingNextPage) {
              fetchNextPage();
            }
          }}
          onEndReachedThreshold={0.5}
          ListFooterComponent={() => 
            isFetchingNextPage ? (
              <View style={{ paddingVertical: verticalScale(20) }}>
                <ActivityIndicator color={tokens.colors.mahogany} />
              </View>
            ) : null
          }
          showsVerticalScrollIndicator={false}
          onScroll={Animated.event(
            [{ nativeEvent: { contentOffset: { y: globalScrollY } } }],
            { useNativeDriver: true }
          )}
          scrollEventThrottle={16}
        />

        <ImagePickerModal
          visible={showImagePicker}
          onClose={() => setShowImagePicker(false)}
          onSelectCamera={handleCamera}
          onSelectGallery={handleGallery}
        />
      </View>
    </KeyboardAvoidingView>
  );
});

const styles = StyleSheet.create({
  container: { 
    flex: 1, 
    backgroundColor: tokens.colors.bg,
  },
  inlineHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: verticalScale(16),
    marginTop: verticalScale(8),
  },
  headerTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(6),
  },
  titleMini: {
    fontFamily: FontNames.parkinsans,
    fontSize: moderateScale(22),
    color: tokens.colors.text,
    fontWeight: '800',
  },
  headerButtonsMini: {
    flexDirection: 'row',
    gap: scale(8),
  },
  manageCatBtnMini: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    paddingHorizontal: scale(10),
    paddingVertical: verticalScale(8),
    borderRadius: tokens.radius.lg,
    gap: scale(6),
    borderWidth: 1,
    borderColor: tokens.colors.borderLight,
  },
  manageCatBtnTextMini: {
    fontFamily: FontNames.parkinsans,
    fontSize: moderateScale(12),
    fontWeight: '700',
    color: tokens.colors.text,
  },
  addBtnMini: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scale(12),
    paddingVertical: verticalScale(8),
    borderRadius: tokens.radius.lg,
    overflow: 'hidden',
  },
  addBtnTextMini: {
    fontFamily: FontNames.parkinsans,
    fontWeight: '800',
    fontSize: moderateScale(12),
    color: '#FFFFFF',
  },
  list: { 
    paddingHorizontal: scale(16),
    paddingTop: verticalScale(8),
  },
  categoryManager: { 
    borderRadius: tokens.radius.xl, 
    padding: scale(20),
    marginBottom: verticalScale(20), 
    borderWidth: 1, 
    borderColor: tokens.colors.borderLight,
    overflow: 'hidden',
  },
  categoryManagerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: verticalScale(16),
  },
  managerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(12),
  },
  managerIconCircle: {
    width: scale(36),
    height: scale(36),
    borderRadius: scale(18),
    backgroundColor: tokens.colors.mahoganyDim,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: tokens.colors.mahogany,
  },
  closeManagerBtn: {
    width: scale(32),
    height: scale(32),
    borderRadius: scale(16),
    backgroundColor: 'rgba(255,255,255,0.05)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  categoryManagerTitle: { 
    fontFamily: FontNames.parkinsans, 
    fontSize: moderateScale(16), 
    fontWeight: '800', 
    color: tokens.colors.text, 
  },
  addCategoryRow: { 
    flexDirection: 'row', 
    gap: scale(10), 
    marginBottom: verticalScale(16),
  },
  addCategoryInput: { 
    flex: 1, 
    backgroundColor: 'rgba(255, 255, 255, 0.03)', 
    color: tokens.colors.text, 
    padding: scale(14), 
    borderRadius: tokens.radius.lg, 
    fontFamily: FontNames.parkinsans, 
    fontSize: moderateScale(14), 
    borderWidth: 1, 
    borderColor: tokens.colors.borderLight,
  },
  addCategoryBtn: { 
    backgroundColor: tokens.colors.sage, 
    paddingHorizontal: scale(14), 
    borderRadius: tokens.radius.lg, 
    justifyContent: 'center', 
    alignItems: 'center',
  },
  catManageBadge: {
    marginRight: scale(8),
    marginBottom: verticalScale(8),
    paddingHorizontal: scale(12),
    paddingVertical: verticalScale(8),
    borderRadius: tokens.radius.pill,
  },
  catManageContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(10),
  },
  catDeleteBtn: {
    padding: scale(4),
    backgroundColor: 'rgba(201, 107, 107, 0.1)',
    borderRadius: scale(6),
  },
  catManageText: { 
    fontFamily: FontNames.parkinsans, 
    fontSize: moderateScale(13), 
    fontWeight: '700',
    color: tokens.colors.text,
  },
  searchRow: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    marginBottom: verticalScale(20),
    gap: scale(12),
  },
  searchInputContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: tokens.radius.pill,
    paddingHorizontal: scale(16),
    borderWidth: 1,
    borderColor: tokens.colors.borderLight,
    gap: scale(12),
  },
  searchInput: { 
    flex: 1,
    color: tokens.colors.text, 
    paddingVertical: verticalScale(14), 
    fontFamily: FontNames.parkinsans, 
    fontSize: moderateScale(14),
    fontWeight: '600',
  },
  countContainer: {
    marginLeft: scale(4),
  },
  addForm: { 
    borderRadius: tokens.radius.xl, 
    padding: scale(20),
    marginBottom: verticalScale(24), 
    borderWidth: 1, 
    borderColor: tokens.colors.borderLight,
    overflow: 'hidden',
  },
  addFormHeader: {
    marginBottom: verticalScale(16),
  },
  addFormTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(12),
  },
  addFormIconCircle: {
    width: scale(36),
    height: scale(36),
    borderRadius: scale(18),
    backgroundColor: tokens.colors.mahoganyDim,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: tokens.colors.mahogany,
  },
  addFormActions: {
    marginTop: verticalScale(24),
  },
  formTitle: { 
    color: tokens.colors.text, 
    fontFamily: FontNames.parkinsans, 
    fontWeight: '800', 
    fontSize: moderateScale(18), 
  },
  inputLabel: { 
    color: tokens.colors.textMuted, 
    fontFamily: FontNames.parkinsans, 
    fontSize: moderateScale(11), 
    marginBottom: verticalScale(4), 
    fontWeight: '800', 
    textTransform: 'uppercase', 
    letterSpacing: 1,
  },
  input: { 
    backgroundColor: 'rgba(255, 255, 255, 0.03)', 
    color: tokens.colors.text, 
    padding: scale(14),
    borderRadius: tokens.radius.lg,
    marginBottom: verticalScale(16),
    borderWidth: 1,
    borderColor: tokens.colors.borderLight,
    fontFamily: FontNames.parkinsans,
    fontWeight: '600',
  },
  row: { 
    flexDirection: 'row', 
    marginHorizontal: scale(-6), 
    flexWrap: 'wrap' 
  },
  flex1: { 
    flex: 1, 
    marginHorizontal: scale(6), 
    minWidth: scale(100) 
  },
  formSection: { 
    marginBottom: verticalScale(4) 
  },
  catRow: { 
    flexDirection: 'row', 
    flexWrap: 'wrap', 
    marginBottom: verticalScale(20), 
    marginTop: verticalScale(4),
    gap: scale(8),
  },
  catBtn: { 
    paddingHorizontal: scale(14), 
    paddingVertical: verticalScale(10), 
    borderRadius: tokens.radius.lg, 
    backgroundColor: 'rgba(255, 255, 255, 0.03)', 
    borderWidth: 1, 
    borderColor: tokens.colors.borderLight, 
    overflow: 'hidden',
    minHeight: verticalScale(42),
    justifyContent: 'center',
  },
  catActive: { 
    backgroundColor: 'transparent',
    borderColor: tokens.colors.mahogany,
  },
  quickAddToggle: {
    width: verticalScale(42),
    height: verticalScale(42),
    borderRadius: tokens.radius.lg,
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderWidth: 1,
    borderColor: tokens.colors.borderLight,
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
  },
  quickAddContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: tokens.radius.lg,
    borderWidth: 1,
    borderColor: tokens.colors.mahogany,
    paddingRight: scale(4),
    height: verticalScale(42),
    minWidth: scale(180),
    flexGrow: 1,
  },
  quickAddInput: {
    flex: 1,
    paddingHorizontal: scale(14),
    color: tokens.colors.text,
    fontFamily: FontNames.parkinsans,
    fontSize: moderateScale(14),
    fontWeight: '700',
    height: '100%',
  },
  quickAddActionBtn: {
    padding: scale(6),
    marginLeft: scale(4),
  },
  catText: { 
    fontFamily: FontNames.parkinsans, 
    fontSize: moderateScale(13), 
    fontWeight: '700',
    color: tokens.colors.textMuted,
  },
  catTextActive: { 
    color: tokens.colors.text,
  },
  saveBtn: { 
    height: verticalScale(50),
    borderRadius: tokens.radius.lg, 
    alignItems: 'center',
    flexDirection: 'row',
    gap: scale(8),
    justifyContent: 'center',
    overflow: 'hidden',
  },
  btnDisabled: { 
    opacity: 0.5,
  },
  saveBtnText: { 
    fontFamily: FontNames.parkinsans, 
    fontWeight: '800', 
    fontSize: moderateScale(16), 
    color: '#FFFFFF',
  },
  listItemWrapper: { 
    marginBottom: verticalScale(16),
    borderRadius: tokens.radius.xl,
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderWidth: 1,
    borderColor: tokens.colors.borderLight,
    overflow: 'hidden',
    minHeight: verticalScale(84),
    justifyContent: 'center',
  },
  item: { 
    padding: scale(16), 
  },
  itemMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(14),
  },
  itemImageCircle: { 
    width: scale(56), 
    height: scale(56), 
    borderRadius: scale(28), 
    overflow: 'hidden', 
    backgroundColor: tokens.colors.bg,
    borderWidth: 1, 
    borderColor: tokens.colors.borderLight,
  },
  thumbImage: { width: '100%', height: '100%' },
  thumbPlaceholder: { 
    flex: 1,
    justifyContent: 'center', 
    alignItems: 'center',
  },
  thumbPlaceholderText: { 
    fontFamily: FontNames.parkinsans, 
    fontSize: moderateScale(20), 
    fontWeight: '800',
  },
  thumbPlaceholderFlorWatermark: {
    position: 'absolute',
    width: '80%',
    height: '80%',
    opacity: 0.18,
  },
  itemInfo: { flex: 1 },
  itemName: { 
    fontFamily: FontNames.parkinsans, 
    color: tokens.colors.text, 
    fontSize: moderateScale(16), 
    fontWeight: '700', 
    marginBottom: verticalScale(4) 
  },
  itemMeta: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: scale(12),
  },
  itemPrice: { 
    fontFamily: FontNames.jetBrainsMono, 
    color: tokens.colors.mahogany, 
    fontSize: moderateScale(15),
    fontWeight: '800',
  },
  stockDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(6),
    backgroundColor: 'rgba(255,255,255,0.03)',
    paddingHorizontal: scale(8),
    paddingVertical: verticalScale(2),
    borderRadius: tokens.radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.05)',
  },
  stockDot: {
    width: scale(6),
    height: scale(6),
    borderRadius: scale(3),
  },
  itemStockText: {
    fontFamily: FontNames.parkinsans,
    fontSize: moderateScale(12),
    fontWeight: '800',
    color: tokens.colors.textSecondary,
  },
  itemChevron: {
    marginLeft: scale(4),
  },
  editCard: { 
    borderRadius: tokens.radius.xl, 
    padding: scale(20),
    marginBottom: verticalScale(24),
    borderWidth: 1.5, 
    borderColor: tokens.colors.mahogany, 
    overflow: 'hidden',
  },
  closeEditBtn: {
    position: 'absolute',
    top: scale(16),
    right: scale(16),
    zIndex: 10,
    padding: scale(8),
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: tokens.radius.pill,
  },
  // --- Compact image picker card (shared by edit + new) ---
  imagePickerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: tokens.radius.lg,
    borderWidth: 1,
    borderColor: tokens.colors.borderLight,
    padding: scale(12),
    marginBottom: verticalScale(18),
    gap: scale(14),
  },
  imagePickerThumb: {
    width: scale(64),
    height: scale(64),
    borderRadius: scale(12),
    overflow: 'hidden',
    position: 'relative',
  },
  imagePickerThumbImg: {
    width: '100%',
    height: '100%',
  },
  imagePickerThumbEmpty: {
    flex: 1,
    backgroundColor: tokens.colors.mahoganyDim,
    justifyContent: 'center',
    alignItems: 'center',
  },
  imagePickerCamBadge: {
    position: 'absolute',
    bottom: scale(4),
    right: scale(4),
    width: scale(22),
    height: scale(22),
    borderRadius: scale(11),
    backgroundColor: tokens.colors.mahogany,
    justifyContent: 'center',
    alignItems: 'center',
  },
  imagePickerInfo: {
    flex: 1,
    gap: verticalScale(4),
  },
  imagePickerLabel: {
    color: tokens.colors.text,
    fontFamily: FontNames.parkinsans,
    fontSize: moderateScale(14),
    fontWeight: '700',
  },
  imagePickerSub: {
    color: tokens.colors.textMuted,
    fontFamily: FontNames.parkinsans,
    fontSize: moderateScale(12),
    fontWeight: '500',
  },
  imagePickerArrow: {
    padding: scale(4),
  },
  editActions: { 
    marginTop: verticalScale(24),
    gap: verticalScale(16),
  },
  editSecondaryRow: {
    flexDirection: 'row',
    gap: scale(16),
  },
  cancelBtnOutline: {
    height: verticalScale(44),
    borderRadius: tokens.radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: scale(8),
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderWidth: 1,
    borderColor: tokens.colors.borderLight,
  },
  cancelBtnOutlineText: {
    fontFamily: FontNames.parkinsans,
    fontWeight: '700',
    fontSize: moderateScale(13),
    color: tokens.colors.textMuted,
  },
  deleteBtnOutline: {
    height: verticalScale(44),
    borderRadius: tokens.radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: scale(8),
    backgroundColor: 'rgba(201, 107, 107, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(201, 107, 107, 0.35)',
  },
  deleteBtnOutlineText: {
    fontFamily: FontNames.parkinsans,
    fontWeight: '700',
    fontSize: moderateScale(13),
    color: tokens.colors.coral,
  },

  cancelBtn: { 
    height: verticalScale(48),
    alignItems: 'center', 
    justifyContent: 'center',
    marginTop: verticalScale(12),
  },
  cancelBtnText: { 
    color: tokens.colors.textMuted, 
    fontFamily: FontNames.parkinsans, 
    fontWeight: '700', 
    fontSize: moderateScale(15) 
  },
  // (addImageSection styles merged into imagePickerCard above)
  empty: { 
    color: tokens.colors.textMuted, 
    fontFamily: FontNames.parkinsans, 
    textAlign: 'center', 
    marginTop: verticalScale(60),
    fontWeight: '700',
  },
  retryBtn: {
    backgroundColor: tokens.colors.coralDim,
    paddingHorizontal: scale(24),
    paddingVertical: verticalScale(12),
    borderRadius: tokens.radius.pill,
    borderWidth: 1,
    borderColor: tokens.colors.coral,
    marginTop: verticalScale(16),
  },
  retryBtnText: {
    color: tokens.colors.coral,
    fontFamily: FontNames.parkinsans,
    fontWeight: '800',
    fontSize: moderateScale(14),
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: verticalScale(40),
  },
  cancelBtnAdd: { 
    height: verticalScale(48),
    alignItems: 'center', 
    justifyContent: 'center',
  },

  // ── "Nuevo Producto" form ──────────────────────────────────────
  formRow: {
    flexDirection: 'row',
    gap: scale(12),
    marginBottom: verticalScale(14),
  },
  formGroup: {
    marginBottom: verticalScale(14),
  },
  formLabel: {
    color: tokens.colors.textMuted,
    fontFamily: FontNames.parkinsans,
    fontSize: moderateScale(11),
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: verticalScale(6),
  },
  formInput: {
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    color: tokens.colors.text,
    paddingHorizontal: scale(14),
    paddingVertical: verticalScale(12),
    borderRadius: tokens.radius.lg,
    borderWidth: 1,
    borderColor: tokens.colors.borderLight,
    fontFamily: FontNames.parkinsans,
    fontWeight: '600',
    fontSize: moderateScale(14),
  },
  formActions: {
    marginTop: verticalScale(20),
    gap: verticalScale(10),
  },
  saveBtnDisabled: {
    opacity: 0.4,
  },
  // category chips inside new-product form
  catChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: scale(8),
    marginTop: verticalScale(4),
  },
  catChip: {
    paddingHorizontal: scale(12),
    paddingVertical: verticalScale(8),
    borderRadius: tokens.radius.pill,
  },
  catChipTouch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(6),
  },
  catChipText: {
    fontFamily: FontNames.parkinsans,
    fontSize: moderateScale(13),
    fontWeight: '700',
    color: tokens.colors.textMuted,
  },
  catChipTextSelected: {
    color: '#FFFFFF',
  },
  // quick-add inline input
  quickCatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: tokens.radius.pill,
    borderWidth: 1,
    borderColor: tokens.colors.mahogany,
    paddingRight: scale(4),
    height: verticalScale(38),
    minWidth: scale(140),
    overflow: 'hidden',
  },
  quickCatInput: {
    flex: 1,
    paddingHorizontal: scale(12),
    color: tokens.colors.text,
    fontFamily: FontNames.parkinsans,
    fontSize: moderateScale(13),
    fontWeight: '700',
    height: '100%',
  },
  quickCatConfirm: {
    width: scale(30),
    height: scale(30),
    borderRadius: scale(15),
    backgroundColor: tokens.colors.mahogany,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // image placeholder inside new-product picker
  imagePickerPlaceholder: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.04)',
    justifyContent: 'center',
    alignItems: 'center',
    gap: verticalScale(4),
  },
  imagePickerPlaceholderText: {
    fontFamily: FontNames.parkinsans,
    fontSize: moderateScale(11),
    fontWeight: '700',
    color: tokens.colors.textMuted,
  },

  // ── New-product photo picker (full-width card) ──────────────────
  photoPickerCard: {
    height: verticalScale(116),
    borderRadius: tokens.radius.xl,
    borderWidth: 1.5,
    borderColor: tokens.colors.mahogany,
    borderStyle: 'dashed',
    marginBottom: verticalScale(18),
    overflow: 'hidden',
    backgroundColor: tokens.colors.mahoganyDim,
  },
  photoPickerEmpty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: verticalScale(6),
  },
  photoPickerIconRing: {
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: verticalScale(4),
  },
  photoPickerLabel: {
    fontFamily: FontNames.parkinsans,
    fontSize: moderateScale(14),
    fontWeight: '700',
    color: tokens.colors.text,
  },
  photoPickerSub: {
    fontFamily: FontNames.parkinsans,
    fontSize: moderateScale(12),
    fontWeight: '500',
    color: tokens.colors.textMuted,
  },
  photoPickerImg: {
    width: '100%',
    height: '100%',
  },
});

