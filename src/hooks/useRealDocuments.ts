import { useState, useEffect } from 'react'
import { supabase, type Document } from '../lib/supabase'
import { useUserManagement } from '../hooks'
import { documentContentType, documentFilePath, isLegacyDocumentPath, validateDocumentFile } from '../utils/documentFiles'

export const useDocuments = () => {
  const { userProfile } = useUserManagement()
  const [documents, setDocuments] = useState<Document[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchDocuments = async () => {
    try {
      setLoading(true)
      const { data, error } = await supabase
        .from('documents')
        .select('*')
        .order('created_at', { ascending: false })

      if (error) throw error
      setDocuments(data || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setLoading(false)
    }
  }

  const uploadDocument = async (file: File, metadata: {
    category: string
    expiryDate?: string
    tags: string[]
    description?: string
  }) => {
    try {
      // Upload file to Supabase Storage
      const problem = validateDocumentFile(file)
      if (problem) throw new Error(problem)
      if (!userProfile?.organization_id) throw new Error('Your profile is still loading. Try again.')
      const filePath = documentFilePath(userProfile.organization_id, userProfile.id, file.name, crypto.randomUUID())

      const { error: uploadError } = await supabase.storage
        .from('documents')
        .upload(filePath, file, { upsert: false, contentType: documentContentType(file.name)! })

      if (uploadError) throw uploadError

      // Insert document record
      const { data, error: insertError } = await supabase
        .from('documents')
        .insert({
          name: file.name,
          category: metadata.category,
          expiry_date: metadata.expiryDate || null,
          size: file.size,
          status: 'Active',
          file_path: filePath,
          tags: metadata.tags,
          description: metadata.description || null,
          organization_id: userProfile.organization_id
        })
        .select()
        .single()

      if (insertError) {
        // Remove the file again so no unlisted file is left behind.
        await supabase.storage.from('documents').remove([filePath])
        throw insertError
      }

      setDocuments(prev => [data, ...prev])
      return data
    } catch (err) {
      throw err instanceof Error ? err : new Error('Upload failed')
    }
  }

  const updateDocument = async (id: string, updates: {
    category?: string
    expiry_date?: string | null
    tags?: string[]
    description?: string | null
  }) => {
    try {
      const { data, error } = await supabase
        .from('documents')
        .update(updates)
        .eq('id', id)
        .select()
        .single()

      if (error) throw error

      setDocuments(prev => prev.map(doc => doc.id === id ? data : doc))
      return data
    } catch (err) {
      throw err instanceof Error ? err : new Error('Update failed')
    }
  }

  const removeFile = async (filePath: string) => {
    const { error } = await supabase.storage.from('documents').remove([filePath])
    if (error) throw new Error(`The file could not be deleted: ${error.message}`)
    // An empty result is fine here: the file may already be gone (a "broken" entry).
  }

  /** Only the uploader and admins may delete; the database enforces it. */
  const deleteDocument = async (id: string, filePath: string) => {
    // Files from before CHG-0009 can only be deleted while their list entry
    // exists, so for those the file goes first.
    const legacy = isLegacyDocumentPath(filePath)
    if (legacy) await removeFile(filePath)

    const { data, error: deleteError } = await supabase
      .from('documents')
      .delete()
      .eq('id', id)
      .select('id')

    if (deleteError) throw new Error(deleteError.message)
    // Row level security skips rows you may not delete instead of raising an error.
    if (!data || data.length === 0) throw new Error('Only the person who uploaded this document or an admin can delete it.')

    setDocuments(prev => prev.filter(doc => doc.id !== id))
    if (!legacy) await removeFile(filePath)
  }

  const downloadDocument = async (filePath: string, fileName: string) => {
    try {
      const { data, error } = await supabase.storage
        .from('documents')
        .download(filePath)

      if (error) throw error

      const url = URL.createObjectURL(data)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (err) {
      throw err instanceof Error ? err : new Error('Download failed')
    }
  }

  const readDocumentContent = async (filePath: string): Promise<string | null> => {
    try {
      const { data, error } = await supabase.storage
        .from('documents')
        .download(filePath)

      if (error) throw error

      const text = await data.text()
      return text
    } catch (err) {
      console.error('Error reading document content:', err)
      return null
    }
  }

  useEffect(() => {
    if (userProfile) {
      fetchDocuments()
    }
  }, [userProfile])

  return {
    documents,
    loading,
    error,
    uploadDocument,
    updateDocument,
    deleteDocument,
    downloadDocument,
    readDocumentContent,
    refetch: fetchDocuments
  }
}